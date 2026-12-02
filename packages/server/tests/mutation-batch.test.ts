import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { sql } from "kysely";
import type { DatabaseKind } from "../src/db/database";
import { migrateToLatest } from "../src/db/migrator";
import { insertStoredMutation } from "../src/repositories/applied-mutations";
import { ApiError } from "../src/utils/errors";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import { FailingRollbackPlugin } from "./db/failing-rollback";
import type { TestDatabase } from "./db/databases";
import { evenExpense } from "./expense-mutations";
import { insertParticipantRow } from "./group-rows";
import { fixedIdSequence } from "./ids";
import { captureLogs, stopCapturingLogs } from "./logs";
import {
  applied,
  asReplayed,
  contiguous,
  insertBatchGroup,
  mutationOf,
  readCounter,
  readSeqs,
  recordingDependencies,
  rejected,
  sendBatch,
  summaries,
} from "./mutation-batches";
import type { BatchGroup } from "./mutation-batches";
import { mutationRejectionCode, rejectionOf } from "./rejection";

const nextId = fixedIdSequence();

/** Name of the trigger with which a test makes the database refuse to store one result. */
const FAILING_TRIGGER = "refuse_stored_result";

/** Counter of a group and the number the listener of its log was told, as the listener saw them. */
type ObservedAdvance = {
  readonly committedCounter: number;
  readonly lastSeq: number;
};

/**
 * Reads the log counter of a group in another process, synchronously.
 *
 * The event loop of the test waits for the child: a transaction of the test that is still open when this runs cannot
 * commit in the meantime, and the child, which sees only what is committed, reads the counter as it was before it.
 */
function readCommittedCounter(url: string, groupId: string): number {
  const child = Bun.spawnSync([process.execPath, join(import.meta.dir, "db", "counter-reader.ts"), url, groupId], {
    stderr: "pipe",
  });

  if (child.exitCode !== 0) {
    throw new Error(`The reader of the counter failed: ${child.stderr.toString()}`);
  }

  return Number(child.stdout.toString());
}

describe.each(DATABASE_KINDS)("mutation batch on %s", (kind: DatabaseKind) => {
  let database: TestDatabase;

  /** Makes the database refuse to store the result of one mutation, after the mutation took its log number. */
  async function refuseToStore(mutationId: string): Promise<void> {
    const id = sql.lit(mutationId);

    if (kind === "postgres") {
      await sql`create function ${sql.id(FAILING_TRIGGER)}() returns trigger language plpgsql as $$
        begin raise exception 'The test refuses to store this result.'; end $$`.execute(database.db);
      await sql`create trigger ${sql.id(FAILING_TRIGGER)} before insert on applied_mutations for each row
        when (new.mutation_id = ${id}) execute function ${sql.id(FAILING_TRIGGER)}()`.execute(database.db);

      return;
    }

    await sql`create trigger ${sql.id(FAILING_TRIGGER)} before insert on applied_mutations
      when new.mutation_id = ${id} begin select raise(abort, 'The test refuses to store this result.'); end`.execute(
      database.db,
    );
  }

  async function storeAgain(): Promise<void> {
    if (kind === "postgres") {
      await sql`drop trigger if exists ${sql.id(FAILING_TRIGGER)} on applied_mutations`.execute(database.db);
      await sql`drop function if exists ${sql.id(FAILING_TRIGGER)}()`.execute(database.db);

      return;
    }

    await sql`drop trigger if exists ${sql.id(FAILING_TRIGGER)}`.execute(database.db);
  }

  async function newGroup(): Promise<BatchGroup> {
    return await insertBatchGroup(database.db, nextId);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterEach(async () => {
    await storeAgain();
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("applies each type of mutation in order, with contiguous numbers", async () => {
    const group = await newGroup();
    const bobId = nextId();
    const zoeId = nextId();
    const categoryId = nextId();
    const expenseId = nextId();
    const results = await sendBatch(recordingDependencies(database.db), group, [
      mutationOf("participant.upsert", {
        mutationId: nextId(),
        entityId: bobId,
        name: "Bob",
      }),
      mutationOf("participant.upsert", {
        mutationId: nextId(),
        entityId: zoeId,
        name: "Zoe",
      }),
      mutationOf("category.upsert", {
        mutationId: nextId(),
        entityId: categoryId,
        name: "Food",
        icon: "🍕",
      }),
      mutationOf("expense.upsert", {
        mutationId: nextId(),
        entityId: expenseId,
        expense: {
          ...evenExpense(group.aliceId, [group.aliceId, bobId]),
          categoryId,
        },
      }),
      mutationOf("group.update", {
        mutationId: nextId(),
        baseRev: 1,
        title: "Flat",
      }),
      mutationOf("expense.delete", {
        mutationId: nextId(),
        entityId: expenseId,
        baseRev: 1,
      }),
      mutationOf("category.delete", {
        mutationId: nextId(),
        entityId: categoryId,
        baseRev: 1,
      }),
      mutationOf("participant.delete", {
        mutationId: nextId(),
        entityId: zoeId,
        baseRev: 1,
      }),
    ]);

    expect(summaries(results)).toEqual([
      applied(1, 1),
      applied(1, 2),
      applied(1, 3),
      applied(1, 4),
      applied(2, 5),
      applied(null, 6),
      applied(null, 7),
      applied(null, 8),
    ]);
    expect(await readSeqs(database.db, group.groupId)).toEqual(contiguous(8));
    expect(await readCounter(database.db, group.groupId)).toBe(8);
  });

  test("answers a mutation sent again with its stored result, replayed, and writes nothing more", async () => {
    const group = await newGroup();
    const batch = [
      mutationOf("participant.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        name: "Bob",
      }),
      mutationOf("participant.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        name: "alice",
      }),
    ];
    const first = await sendBatch(recordingDependencies(database.db), group, batch);
    const second = await sendBatch(recordingDependencies(database.db), group, batch);

    expect(summaries(first)).toEqual([applied(1, 1), rejected("name_taken")]);
    expect(second).toEqual(first.map(asReplayed));
    expect(await readSeqs(database.db, group.groupId)).toEqual([1]);
  });

  test("rejects a mutationId used again for another mutation, and keeps the result of the first one", async () => {
    const group = await newGroup();
    const mutationId = nextId();
    const original = mutationOf("participant.upsert", {
      mutationId,
      entityId: nextId(),
      name: "Bob",
    });
    const dependencies = recordingDependencies(database.db);

    await sendBatch(dependencies, group, [original]);

    const results = await sendBatch(dependencies, group, [
      mutationOf("category.upsert", {
        mutationId,
        entityId: nextId(),
        name: "Food",
        icon: "🍕",
      }),
      {
        ...original,
        name: "Robert",
      },
      original,
    ]);

    expect(summaries(results)).toEqual([
      rejected("invalid_mutation"),
      rejected("invalid_mutation"),
      asReplayed(applied(1, 1)),
    ]);
    expect(await readSeqs(database.db, group.groupId)).toEqual([1]);
  });

  test("answers a result stored without a digest again, whatever the mutation sent under its mutationId", async () => {
    const group = await newGroup();
    const mutationId = nextId();

    await insertStoredMutation(
      database.db,
      group.groupId,
      {
        result: {
          mutationId,
          status: "applied",
          code: null,
          detail: null,
          rev: 1,
          seq: 1,
          current: null,
        },
        requestDigest: null,
      },
      Date.now(),
    );

    const results = await sendBatch(recordingDependencies(database.db), group, [
      mutationOf("category.upsert", {
        mutationId,
        entityId: nextId(),
        name: "Food",
        icon: "🍕",
      }),
    ]);

    expect(summaries(results)).toEqual([asReplayed(applied(1, 1))]);
  });

  test("replays a mutation sent again with its fields in another order", async () => {
    const group = await newGroup();
    const mutationId = nextId();
    const entityId = nextId();
    const dependencies = recordingDependencies(database.db);

    await sendBatch(dependencies, group, [
      {
        type: "participant.upsert",
        mutationId,
        entityId,
        name: "Bob",
      },
    ]);

    const results = await sendBatch(dependencies, group, [
      {
        name: "Bob",
        entityId,
        mutationId,
        type: "participant.upsert",
      },
    ]);

    expect(summaries(results)).toEqual([asReplayed(applied(1, 1))]);
  });

  test("answers the same mutation twice in one batch with its result, then replayed", async () => {
    const group = await newGroup();
    const mutation = mutationOf("participant.upsert", {
      mutationId: nextId(),
      entityId: nextId(),
      name: "Bob",
    });
    const results = await sendBatch(recordingDependencies(database.db), group, [mutation, mutation]);

    expect(results.map((result) => [result.seq, result.replayed])).toEqual([
      [1, false],
      [1, true],
    ]);
    expect(await readSeqs(database.db, group.groupId)).toEqual([1]);
  });

  test("rejects a mutation alone between two applied ones, which consumes no number and leaves no gap", async () => {
    const group = await newGroup();
    const results = await sendBatch(recordingDependencies(database.db), group, [
      mutationOf("participant.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        name: "Bob",
      }),
      mutationOf("participant.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        name: "BOB",
      }),
      mutationOf("category.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        name: "Food",
        icon: "🍕",
      }),
    ]);

    expect(summaries(results)).toEqual([applied(1, 1), rejected("name_taken"), applied(1, 2)]);
    expect(await readSeqs(database.db, group.groupId)).toEqual([1, 2]);
    expect(await readCounter(database.db, group.groupId)).toBe(2);
  });

  test("rejects an invalid payload or an unknown type alone, with invalid_mutation and no detail", async () => {
    const group = await newGroup();
    const results = await sendBatch(recordingDependencies(database.db), group, [
      mutationOf("participant.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        name: "Bob",
      }),
      {
        type: "participant.upsert",
        mutationId: nextId(),
        entityId: nextId(),
        name: "x".repeat(200),
      },
      {
        type: "expense.upsert",
        mutationId: nextId(),
        entityId: nextId(),
        expense: {
          ...evenExpense(group.aliceId, [group.aliceId]),
          shares: [
            {
              participantId: group.aliceId,
              shareMinor: 3000,
            },
          ],
        },
      },
      {
        type: "media.delete",
        mutationId: nextId(),
      },
      mutationOf("category.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        name: "Food",
        icon: "🍕",
      }),
    ]);

    expect(summaries(results)).toEqual([
      applied(1, 1),
      rejected("invalid_mutation"),
      rejected("invalid_mutation"),
      rejected("invalid_mutation"),
      applied(1, 2),
    ]);
    expect(await readSeqs(database.db, group.groupId)).toEqual([1, 2]);
  });

  test("rejects a mutation that breaks a rule of core with the code of that rule as its detail", async () => {
    const group = await newGroup();
    const results = await sendBatch(recordingDependencies(database.db), group, [
      mutationOf("expense.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        expense: {
          ...evenExpense(group.aliceId, [group.aliceId]),
          splitMethod: "percentages",
          shares: [
            {
              participantId: group.aliceId,
              basisPoints: 9000,
            },
          ],
        },
      }),
    ]);

    expect(summaries(results)).toEqual([rejected("invalid_mutation", "split.percentages_sum_mismatch")]);
    expect(await readSeqs(database.db, group.groupId)).toEqual([]);
  });

  test("applies the deletion of an entity that is already gone without a log row", async () => {
    const group = await newGroup();
    const dependencies = recordingDependencies(database.db);
    const results = await sendBatch(dependencies, group, [
      mutationOf("participant.delete", {
        mutationId: nextId(),
        entityId: nextId(),
        baseRev: 1,
      }),
      mutationOf("category.delete", {
        mutationId: nextId(),
        entityId: nextId(),
        baseRev: 1,
      }),
      mutationOf("expense.delete", {
        mutationId: nextId(),
        entityId: nextId(),
        baseRev: 1,
      }),
    ]);

    expect(summaries(results)).toEqual([applied(null, null), applied(null, null), applied(null, null)]);
    expect(await readCounter(database.db, group.groupId)).toBe(0);
    expect(dependencies.advances).toEqual([]);
  });

  test("fails the whole batch when a mutation fails after taking its number, and leaves no gap", async () => {
    const group = await newGroup();
    const failing = nextId();
    const batch = [
      mutationOf("participant.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        name: "Bob",
      }),
      mutationOf("participant.upsert", {
        mutationId: failing,
        entityId: nextId(),
        name: "Zoe",
      }),
      mutationOf("category.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        name: "Food",
        icon: "🍕",
      }),
    ];
    const dependencies = recordingDependencies(database.db);

    await refuseToStore(failing);

    expect(String(await rejectionOf(sendBatch(dependencies, group, batch)))).toContain("refuses to store");
    expect(await readCounter(database.db, group.groupId)).toBe(0);
    expect(dependencies.advances).toEqual([]);

    await storeAgain();

    expect(summaries(await sendBatch(dependencies, group, batch))).toEqual([
      applied(1, 1),
      applied(1, 2),
      applied(1, 3),
    ]);
    expect(await readSeqs(database.db, group.groupId)).toEqual(contiguous(3));
  });

  describe("listener of the group log", () => {
    test("learns the last number once the batch is committed", async () => {
      const group = await newGroup();
      const dependencies = recordingDependencies(database.db);

      await sendBatch(dependencies, group, [
        mutationOf("participant.upsert", {
          mutationId: nextId(),
          entityId: nextId(),
          name: "Bob",
        }),
        mutationOf("category.upsert", {
          mutationId: nextId(),
          entityId: nextId(),
          name: "Food",
          icon: "🍕",
        }),
      ]);

      expect(dependencies.advances).toEqual([
        {
          groupId: group.groupId,
          lastSeq: 2,
        },
      ]);
    });

    test("is told once the transaction of the batch is committed, so that another connection sees the number", async () => {
      const group = await newGroup();
      const observed: ObservedAdvance[] = [];

      await sendBatch(
        {
          ...recordingDependencies(database.db),
          onGroupLogAdvanced: (groupId, lastSeq) => {
            observed.push({
              committedCounter: readCommittedCounter(database.url, groupId),
              lastSeq,
            });
          },
        },
        group,
        [
          mutationOf("participant.upsert", {
            mutationId: nextId(),
            entityId: nextId(),
            name: "Bob",
          }),
        ],
      );

      expect(observed).toEqual([
        {
          committedCounter: 1,
          lastSeq: 1,
        },
      ]);
    });

    test("learns nothing of a batch that wrote no log row: replays, rejections and conflicts", async () => {
      const group = await newGroup();
      const creation = mutationOf("participant.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        name: "Bob",
      });

      await sendBatch(recordingDependencies(database.db), group, [creation]);

      const dependencies = recordingDependencies(database.db);
      const results = await sendBatch(dependencies, group, [
        creation,
        mutationOf("participant.upsert", {
          mutationId: nextId(),
          entityId: nextId(),
          name: "Alice",
        }),
      ]);

      expect(results.map((result) => result.status)).toEqual(["applied", "rejected"]);
      expect(dependencies.advances).toEqual([]);
    });

    test("is not told about a batch that rolls back after applying a mutation", async () => {
      const group = await newGroup();
      const failing = nextId();
      const dependencies = recordingDependencies(database.db);

      await refuseToStore(failing);
      await rejectionOf(
        sendBatch(dependencies, group, [
          mutationOf("participant.upsert", {
            mutationId: nextId(),
            entityId: nextId(),
            name: "Bob",
          }),
          mutationOf("participant.upsert", {
            mutationId: failing,
            entityId: nextId(),
            name: "Zoe",
          }),
        ]),
      );

      expect(dependencies.advances).toEqual([]);
    });

    test("whose error is logged leaves the committed batch answered", async () => {
      const group = await newGroup();
      const logs = captureLogs("error");

      try {
        const results = await sendBatch(
          {
            ...recordingDependencies(database.db),
            onGroupLogAdvanced: () => {
              throw new Error("The listener fails.");
            },
          },
          group,
          [
            mutationOf("participant.upsert", {
              mutationId: nextId(),
              entityId: nextId(),
              name: "Bob",
            }),
          ],
        );

        expect(summaries(results)).toEqual([applied(1, 1)]);
        expect(logs.lines.join("\n")).toContain("failed after the batch was committed");
      } finally {
        stopCapturingLogs();
      }

      expect(await readSeqs(database.db, group.groupId)).toEqual([1]);
    });
  });

  test("fails with the error of a mutation whose savepoint cannot be rolled back, and stores nothing", async () => {
    const group = await newGroup();
    const logs = captureLogs("error");
    let failure: unknown;

    try {
      failure = await rejectionOf(
        sendBatch(recordingDependencies(database.db.withPlugin(new FailingRollbackPlugin())), group, [
          mutationOf("participant.upsert", {
            mutationId: nextId(),
            entityId: nextId(),
            name: "Bob",
          }),
          mutationOf("participant.upsert", {
            mutationId: nextId(),
            entityId: nextId(),
            name: "ALICE",
          }),
          mutationOf("category.upsert", {
            mutationId: nextId(),
            entityId: nextId(),
            name: "Food",
            icon: "🍕",
          }),
        ]),
      );
    } finally {
      stopCapturingLogs();
    }

    const stored = await database.db
      .selectFrom("applied_mutations")
      .select("mutation_id")
      .where("group_id", "=", group.groupId)
      .execute();

    expect(mutationRejectionCode(failure)).toBe("name_taken");
    expect(logs.lines.join("\n")).toContain("could not be rolled back");
    expect(stored).toEqual([]);
    expect(await readCounter(database.db, group.groupId)).toBe(0);
  });

  describe("group lock", () => {
    test("refuses the batch of a member removed before the lock", async () => {
      const group = await newGroup();

      await database.db.deleteFrom("memberships").where("group_id", "=", group.groupId).execute();

      const failure = await rejectionOf(
        sendBatch(recordingDependencies(database.db), group, [
          mutationOf("participant.upsert", {
            mutationId: nextId(),
            entityId: nextId(),
            name: "Bob",
          }),
        ]),
      );

      expect(failure).toBeInstanceOf(ApiError);
      expect(failure).toMatchObject({ code: "not_found" });
      expect(await readCounter(database.db, group.groupId)).toBe(0);
    });

    test("refuses the batch on a group deleted before the lock", async () => {
      const group = await newGroup();

      await database.db.updateTable("groups").set({ deleted_at: Date.now() }).where("id", "=", group.groupId).execute();

      const failure = await rejectionOf(sendBatch(recordingDependencies(database.db), group, []));

      expect(failure).toMatchObject({ code: "group_deleted" });
    });

    test("reads the participants written by an earlier mutation of the batch", async () => {
      const group = await newGroup();
      const bobId = nextId();

      await insertParticipantRow(database.db, group.groupId, {
        id: nextId(),
        name: "Old",
        archived: true,
      });

      const results = await sendBatch(recordingDependencies(database.db), group, [
        mutationOf("participant.upsert", {
          mutationId: nextId(),
          entityId: bobId,
          name: "Bob",
        }),
        mutationOf("expense.upsert", {
          mutationId: nextId(),
          entityId: nextId(),
          expense: evenExpense(bobId, [group.aliceId, bobId]),
        }),
      ]);

      expect(summaries(results)).toEqual([applied(1, 1), applied(1, 2)]);
    });
  });
});

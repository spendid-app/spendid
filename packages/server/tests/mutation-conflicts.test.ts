import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { migrateToLatest } from "../src/db/migrator";
import { categorySchema } from "../src/models/categories";
import { expenseSchema } from "../src/models/expenses";
import { groupSchema } from "../src/models/groups";
import type { MutationResult } from "../src/models/mutation-results";
import type { MutationEnvelope } from "../src/models/mutations";
import { participantSchema } from "../src/models/participants";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { evenExpense } from "./expense-mutations";
import { fixedIdSequence } from "./ids";
import {
  applied,
  conflict,
  contiguous,
  insertBatchGroup,
  mutationOf,
  readSeqs,
  recordingDependencies,
  sendBatch,
  summaries,
} from "./mutation-batches";
import type { BatchGroup } from "./mutation-batches";

const nextId = fixedIdSequence();

/** Result of a mutation alone in its batch. */
function only(results: readonly MutationResult[]): MutationResult {
  const [result] = results;

  if (result === undefined || results.length !== 1) {
    throw new Error(`The batch answered ${results.length} results instead of one.`);
  }

  return result;
}

function participantUpsert(entityId: string, name: string, baseRev: number | null): MutationEnvelope {
  return mutationOf("participant.upsert", {
    mutationId: nextId(),
    entityId,
    name,
    baseRev,
  });
}

function categoryUpsert(entityId: string, name: string, baseRev: number | null): MutationEnvelope {
  return mutationOf("category.upsert", {
    mutationId: nextId(),
    entityId,
    name,
    icon: "🍕",
    baseRev,
  });
}

function weightedExpense(group: BatchGroup, entityId: string, baseRev: number | null): MutationEnvelope {
  return mutationOf("expense.upsert", {
    mutationId: nextId(),
    entityId,
    baseRev,
    expense: {
      ...evenExpense(group.aliceId, [group.aliceId]),
      splitMethod: "shares",
      shares: [
        {
          participantId: group.aliceId,
          weight: 3,
        },
      ],
    },
  });
}

function expenseDelete(entityId: string, baseRev: number): MutationEnvelope {
  return mutationOf("expense.delete", {
    mutationId: nextId(),
    entityId,
    baseRev,
  });
}

describe.each(DATABASE_KINDS)("conflicts of the mutation batch on %s", (kind) => {
  let database: TestDatabase;

  async function send(group: BatchGroup, ...mutations: MutationEnvelope[]): Promise<MutationResult[]> {
    return await sendBatch(recordingDependencies(database.db), group, mutations);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("answers a stale base revision of the group with the group as the caller sees it, and writes nothing", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const rename = (title: string): MutationEnvelope =>
      mutationOf("group.update", {
        mutationId: nextId(),
        baseRev: 1,
        title,
      });

    expect(summaries(await send(group, rename("Flat")))).toEqual([applied(2, 1)]);

    const result = only(await send(group, rename("House")));

    expect(summaries([result])).toEqual([conflict(2)]);
    expect(groupSchema.parse(result.current)).toMatchObject({
      id: group.groupId,
      title: "Flat",
      role: "member",
      participantId: group.aliceId,
      rev: 2,
    });
    expect(await readSeqs(database.db, group.groupId)).toEqual([1]);
  });

  test("does not store a conflict: the same mutation sent again on the revision it showed is applied", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const mutationId = nextId();

    await send(
      group,
      mutationOf("group.update", {
        mutationId: nextId(),
        baseRev: 1,
        icon: "🏠",
      }),
    );

    const stale = mutationOf("group.update", {
      mutationId,
      baseRev: 1,
      title: "House",
    });

    expect(summaries(await send(group, stale))).toEqual([conflict(2)]);
    expect(
      summaries(
        await send(group, {
          ...stale,
          baseRev: 2,
        }),
      ),
    ).toEqual([applied(3, 2)]);
  });

  test("answers a stale base revision of a participant, a category or an expense with its current version", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const bobId = nextId();
    const categoryId = nextId();
    const expenseId = nextId();

    await send(
      group,
      participantUpsert(bobId, "Bob", null),
      categoryUpsert(categoryId, "Food", null),
      weightedExpense(group, expenseId, null),
      participantUpsert(bobId, "Robert", 1),
      categoryUpsert(categoryId, "Meals", 1),
      weightedExpense(group, expenseId, 1),
    );

    const results = await send(
      group,
      participantUpsert(bobId, "Bobby", 1),
      categoryUpsert(categoryId, "Dinners", 1),
      weightedExpense(group, expenseId, 1),
    );

    expect(summaries(results)).toEqual([conflict(2), conflict(2), conflict(2)]);
    expect(participantSchema.parse(results[0]?.current)).toEqual({
      id: bobId,
      name: "Robert",
      archived: false,
      anonymized: false,
      linked: false,
      rev: 2,
    });
    expect(categorySchema.parse(results[1]?.current)).toMatchObject({
      id: categoryId,
      name: "Meals",
      rev: 2,
    });
    expect(expenseSchema.parse(results[2]?.current)).toMatchObject({
      id: expenseId,
      splitMethod: "shares",
      payers: [
        {
          participantId: group.aliceId,
          amountMinor: 3000,
        },
      ],
      shares: [
        {
          participantId: group.aliceId,
          shareMinor: 3000,
          weight: 3,
        },
      ],
      rev: 2,
    });
    expect(await readSeqs(database.db, group.groupId)).toEqual(contiguous(6));
  });

  test("answers an upsert without a base revision on an entity that exists with a conflict, never a change", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const result = only(await send(group, participantUpsert(group.aliceId, "Alicia", null)));

    expect(summaries([result])).toEqual([conflict(1)]);
    expect(participantSchema.parse(result.current)).toMatchObject({
      name: "Alice",
      linked: true,
    });
    expect(await readSeqs(database.db, group.groupId)).toEqual([]);
  });

  test("answers the edit of a deleted expense with its tombstone, whatever the base revision", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const expenseId = nextId();

    await send(group, weightedExpense(group, expenseId, null), expenseDelete(expenseId, 1));

    const results = await send(
      group,
      weightedExpense(group, expenseId, 2),
      weightedExpense(group, expenseId, 1),
      weightedExpense(group, expenseId, null),
    );

    expect(summaries(results)).toEqual([conflict(2), conflict(2), conflict(2)]);
    expect(results.map((result) => result.current)).toEqual([null, null, null]);
    expect(await readSeqs(database.db, group.groupId)).toEqual([1, 2]);
  });

  test("answers the edit of a participant or a category deleted for good with a conflict without a version", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const bobId = nextId();
    const categoryId = nextId();

    await send(
      group,
      participantUpsert(bobId, "Bob", null),
      categoryUpsert(categoryId, "Food", null),
      mutationOf("participant.delete", {
        mutationId: nextId(),
        entityId: bobId,
        baseRev: 1,
      }),
      mutationOf("category.delete", {
        mutationId: nextId(),
        entityId: categoryId,
        baseRev: 1,
      }),
    );

    const results = await send(group, participantUpsert(bobId, "Robert", 1), categoryUpsert(categoryId, "Meals", 1));

    expect(summaries(results)).toEqual([conflict(null), conflict(null)]);
    expect(results.map((result) => result.current)).toEqual([null, null]);
    expect(await readSeqs(database.db, group.groupId)).toEqual(contiguous(4));
  });

  test("answers a deletion on a stale base revision with a conflict, and the deletion of a deleted expense as applied", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const bobId = nextId();
    const expenseId = nextId();

    await send(
      group,
      participantUpsert(bobId, "Bob", null),
      participantUpsert(bobId, "Robert", 1),
      weightedExpense(group, expenseId, null),
      expenseDelete(expenseId, 1),
    );

    const results = await send(
      group,
      mutationOf("participant.delete", {
        mutationId: nextId(),
        entityId: bobId,
        baseRev: 1,
      }),
      expenseDelete(expenseId, 1),
    );

    expect(summaries(results)).toEqual([conflict(2), applied(null, null)]);
    expect(participantSchema.parse(results[0]?.current)).toMatchObject({ name: "Robert" });
    expect(await readSeqs(database.db, group.groupId)).toEqual(contiguous(4));
  });

  test("leaves no gap for a conflict between two applied mutations, and tells the listener nothing of a conflict alone", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const results = await send(
      group,
      participantUpsert(nextId(), "Bob", null),
      participantUpsert(group.aliceId, "Alicia", 4),
      categoryUpsert(nextId(), "Food", null),
    );
    const dependencies = recordingDependencies(database.db);

    await sendBatch(dependencies, group, [participantUpsert(group.aliceId, "Alicia", 4)]);

    expect(summaries(results)).toEqual([applied(1, 1), conflict(1), applied(1, 2)]);
    expect(await readSeqs(database.db, group.groupId)).toEqual([1, 2]);
    expect(dependencies.advances).toEqual([]);
  });
});

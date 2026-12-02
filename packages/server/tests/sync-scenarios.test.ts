import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { MAX_MUTATIONS_PER_BATCH, TOMBSTONE_RETENTION_DAYS } from "@spendid/shared";
import type { Kysely } from "kysely";
import { migrateToLatest } from "../src/db/migrator";
import type { Database } from "../src/db/schema";
import type { Group } from "../src/models/groups";
import type { MutationEnvelope } from "../src/models/mutations";
import { purgeExpiredData } from "../src/services/purge";
import { MediaFiles } from "../src/storage/media-files";
import { mapInSequence } from "../src/utils/sequence";
import { MS_PER_DAY } from "../src/utils/time";
import { TEST_STORAGE_DIR, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { evenExpense } from "./expense-mutations";
import { groupPath, ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { joinPath } from "./invitation-api";
import { readCounter } from "./mutation-batches";
import { SimulatedClient } from "./sync-client";
import {
  categoryUpsert,
  deletePhoto,
  expenseDelete,
  expenseUpsert,
  participantUpsert,
  postMutations,
  uploadPhoto,
} from "./sync-api";
import type { NextId } from "./sync-api";

/** Signing up the account of the file hashes a password on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** Writing a thousand log rows through the API takes a few seconds on each database. */
const BUSY_HISTORY_TIMEOUT_MS = 60_000;

/** Log rows that the client of the catch-up scenario misses. */
const MISSED_CHANGES = 1000;

/** Participants of the busy history, each created once then renamed several times. */
const BUSY_PARTICIPANTS = 10;

/** Renames of each participant of the busy history. */
const RENAMES_PER_PARTICIPANT = 13;

/** Expenses of the busy history, each created then edited once. */
const BUSY_EXPENSES = 330;

/** Expenses of the busy history deleted after their edit. */
const DELETED_EXPENSES = 200;

/** Rows of each page of the snapshot when another client writes between them, so that it spans several pages. */
const SMALL_PAGE = 4;

/** Identifiers that sort before those of the fixed sequence, so that the cursor of a page has already passed them. */
const LOW_IDS = {
  participant: "00000000-0000-7000-8000-000000000001",
  category: "00000000-0000-7000-8000-000000000002",
  expense: "00000000-0000-7000-8000-000000000003",
};

const nextId = fixedIdSequence();

/** Splits mutations into batches of the largest size, in order. */
function batches(mutations: readonly MutationEnvelope[]): MutationEnvelope[][] {
  return Array.from({ length: Math.ceil(mutations.length / MAX_MUTATIONS_PER_BATCH) }, (_, index) =>
    mutations.slice(index * MAX_MUTATIONS_PER_BATCH, (index + 1) * MAX_MUTATIONS_PER_BATCH),
  );
}

/**
 * Builds a history of mutations that each write one log row: creations, edits, renames and deletions.
 *
 * @param next - Source of the identifiers.
 * @returns The mutations, in the order a client sends them, {@link MISSED_CHANGES} of them.
 */
function busyHistory(next: NextId): MutationEnvelope[] {
  const participantIds = Array.from({ length: BUSY_PARTICIPANTS }, () => next());
  const expenseIds = Array.from({ length: BUSY_EXPENSES }, () => next());
  const sharersOf = (index: number): string[] => [
    participantIds[index % BUSY_PARTICIPANTS] ?? "",
    participantIds[(index + 1) % BUSY_PARTICIPANTS] ?? "",
  ];

  return [
    ...participantIds.map((participantId, index) => participantUpsert(next, participantId, `Participant ${index}`)),
    ...expenseIds.map((expenseId, index) =>
      expenseUpsert(next, expenseId, evenExpense(sharersOf(index)[0] ?? "", sharersOf(index))),
    ),
    ...expenseIds.map((expenseId, index) =>
      expenseUpsert(next, expenseId, evenExpense(sharersOf(index)[1] ?? "", sharersOf(index), 4000), 1),
    ),
    ...expenseIds.slice(0, DELETED_EXPENSES).map((expenseId) => expenseDelete(next, expenseId, 2)),
    ...Array.from({ length: RENAMES_PER_PARTICIPANT }, (_, round) =>
      participantIds.map((participantId, index) =>
        participantUpsert(next, participantId, `Participant ${index} v${round + 1}`, round + 1),
      ),
    ).flat(),
  ];
}

/**
 * Brings the log of a group back to an earlier number, as a restore of a backup taken at that number does.
 *
 * @param db - Database of the group.
 * @param groupId - Group whose log is restored.
 * @param seq - Number of the last entry of the backup.
 */
async function restoreLogTo(db: Kysely<Database>, groupId: string, seq: number): Promise<void> {
  await db.deleteFrom("change_log").where("group_id", "=", groupId).where("seq", ">", seq).execute();
  await db.updateTable("groups").set({ change_seq: seq }).where("id", "=", groupId).execute();
}

describe.each(DATABASE_KINDS)("synchronization scenarios on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let member: TestAccount;

  async function newGroup(): Promise<Group> {
    const [group] = await ownerGroup(app, database.db, owner, nextId());

    return group;
  }

  /** Sends mutations in batches, one after the other, and checks that each one is applied. */
  async function send(groupId: string, mutations: readonly MutationEnvelope[]): Promise<void> {
    const results = (
      await mapInSequence(batches(mutations), (batch) => postMutations(app, owner, groupId, batch))
    ).flat();

    expect(results.filter((result) => result.status !== "applied")).toEqual([]);
  }

  /** Reads the state of a group as a new client loads it, once nobody writes. */
  async function serverState(groupId: string): Promise<Record<string, object>> {
    const client = new SimulatedClient(app, owner, groupId);

    await client.loadSnapshot();

    return client.state();
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");
    member = await signUpAccount(app, database, "Member");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test(
    "a client that misses 1,000 changes requests the pages until hasMore is false, applies them and converges",
    async () => {
      const group = await newGroup();
      const client = new SimulatedClient(app, owner, group.id);
      const fromScratch = new SimulatedClient(app, owner, group.id);

      await client.loadSnapshot();

      const before = client.lastSeq;

      await send(group.id, busyHistory(nextId));

      expect(await client.catchUp()).toEqual({
        resetRequired: false,
        pages: 2,
      });
      expect(client.lastSeq).toBe(before + MISSED_CHANGES);
      expect(client.lastSeq).toBe(await readCounter(database.db, group.id));
      expect(client.state()).toEqual(await serverState(group.id));
      expect((await fromScratch.catchUp()).resetRequired).toBe(false);
      expect(fromScratch.state()).toEqual(client.state());
    },
    BUSY_HISTORY_TIMEOUT_MS,
  );

  test("after a restore, a client whose entry at since has another entryId, or has none, must reset", async () => {
    const group = await newGroup();
    const write = async (): Promise<void> => {
      await send(group.id, [participantUpsert(nextId, nextId(), `Guest ${nextId()}`)]);
    };

    await write();

    const atBackup = new SimulatedClient(app, owner, group.id);

    await atBackup.loadSnapshot();

    const backupSeq = atBackup.lastSeq;

    await write();

    const afterBackup = new SimulatedClient(app, owner, group.id);

    await afterBackup.loadSnapshot();
    await write();
    await write();

    const ahead = new SimulatedClient(app, owner, group.id);

    await ahead.loadSnapshot();
    await restoreLogTo(database.db, group.id, backupSeq);
    await write();
    await write();

    expect(afterBackup.lastSeq).toBe(backupSeq + 1);
    expect(ahead.lastSeq).toBe(backupSeq + 3);
    expect(await afterBackup.catchUp()).toMatchObject({ resetRequired: true });
    expect(await ahead.catchUp()).toMatchObject({ resetRequired: true });
    expect(await atBackup.catchUp()).toMatchObject({ resetRequired: false });
    expect(atBackup.lastSeq).toBe(backupSeq + 2);

    await afterBackup.loadSnapshot();
    await ahead.loadSnapshot();

    const state = await serverState(group.id);

    expect([afterBackup.state(), ahead.state()]).toEqual([state, state]);
  });

  test("a client whose since is below min_valid_seq must reset, then converges from the snapshot", async () => {
    const group = await newGroup();
    const client = new SimulatedClient(app, owner, group.id);

    await client.loadSnapshot();
    await send(group.id, [participantUpsert(nextId, nextId(), "Bob")]);
    await database.db
      .updateTable("groups")
      .set({ min_valid_seq: client.lastSeq + 1 })
      .where("id", "=", group.id)
      .execute();

    expect(await client.catchUp()).toMatchObject({ resetRequired: true });
    expect(await client.loadSnapshot()).toMatchObject({ resetRequired: false });
    expect(client.state()).toEqual(await serverState(group.id));
  });

  test("writes during a paginated snapshot: the client catches up from the seq of the first page and converges", async () => {
    const group = await newGroup();
    const participantIds = Array.from({ length: 6 }, () => nextId());
    const expenseIds = Array.from({ length: 12 }, () => nextId());
    const lastExpenseId = expenseIds.at(-1) ?? "";
    const secondToLastExpenseId = expenseIds.at(-2) ?? "";
    const firstParticipantId = participantIds[0] ?? "";

    await send(group.id, [
      ...participantIds.map((participantId, index) => participantUpsert(nextId, participantId, `Friend ${index}`)),
      ...expenseIds.map((expenseId) =>
        expenseUpsert(nextId, expenseId, evenExpense(firstParticipantId, participantIds)),
      ),
    ]);

    const writesBetweenPages: readonly (readonly MutationEnvelope[])[] = [
      [participantUpsert(nextId, LOW_IDS.participant, "Early")],
      [participantUpsert(nextId, firstParticipantId, "Renamed", 1)],
      [expenseDelete(nextId, lastExpenseId, 1)],
      [expenseUpsert(nextId, secondToLastExpenseId, evenExpense(firstParticipantId, [firstParticipantId], 5000), 1)],
      [
        categoryUpsert(nextId, LOW_IDS.category, "Early"),
        expenseUpsert(nextId, LOW_IDS.expense, evenExpense(LOW_IDS.participant, [LOW_IDS.participant])),
      ],
    ];
    const pagesWithWrites: number[] = [];
    const client = new SimulatedClient(app, owner, group.id, SMALL_PAGE);
    const outcome = await client.loadSnapshot(async (pageIndex) => {
      const writes = writesBetweenPages[pageIndex];

      if (writes !== undefined) {
        pagesWithWrites.push(pageIndex);
        await send(group.id, writes);
      }
    });

    expect(pagesWithWrites).toEqual(writesBetweenPages.map((_, index) => index));
    expect(outcome.resetRequired).toBe(false);
    expect(client.lastSeq).toBe(await readCounter(database.db, group.id));
    expect(client.state()).toEqual(await serverState(group.id));
    expect(client.state()).toHaveProperty(`expense:${LOW_IDS.expense}`);
    expect(client.state()).not.toHaveProperty(`expense:${lastExpenseId}`);
  });

  test("photos: a client behind an upload and an expense deletion converges with a new client", async () => {
    const group = await newGroup();
    const keptId = nextId();
    const deletedId = nextId();
    const expense = evenExpense(group.participantId, [group.participantId]);

    await send(group.id, [expenseUpsert(nextId, keptId, expense), expenseUpsert(nextId, deletedId, expense)]);

    const removedLater = await uploadPhoto(app, owner, group.id, keptId, 10);
    const goneWithItsExpense = await uploadPhoto(app, owner, group.id, deletedId);
    const client = new SimulatedClient(app, owner, group.id);

    await client.loadSnapshot();

    expect(client.state()).toHaveProperty([`media:${goneWithItsExpense.id}`]);

    const added = await uploadPhoto(app, owner, group.id, keptId, 20);

    await deletePhoto(app, owner, group.id, removedLater);
    await send(group.id, [expenseDelete(nextId, deletedId, 1)]);

    expect(await client.catchUp()).toMatchObject({ resetRequired: false });
    expect(client.state()).toEqual(await serverState(group.id));
    expect(Object.keys(client.state()).filter((key) => key.startsWith("media:"))).toEqual([`media:${added.id}`]);
  });

  test("linked: a client that catches up on a claim then a departure converges with a new client", async () => {
    const [group, token] = await ownerGroup(app, database.db, owner, nextId());
    const bobId = nextId();

    await send(group.id, [participantUpsert(nextId, bobId, "Bob")]);

    const client = new SimulatedClient(app, owner, group.id);

    await client.loadSnapshot();

    const claim = await requestAs(app, "POST", joinPath(token), member.token, { participantId: bobId });

    expect(claim.status).toBe(200);
    await client.catchUp();

    expect(client.state()[`participant:${bobId}`]).toMatchObject({ linked: true });
    expect(client.state()).toEqual(await serverState(group.id));

    expect((await requestAs(app, "POST", groupPath(group.id, "/leave"), member.token)).status).toBe(204);
    await client.catchUp();

    expect(client.state()[`participant:${bobId}`]).toMatchObject({ linked: false });
    expect(client.state()).toEqual(await serverState(group.id));
  });

  test("purge then catch-up: a client behind the purged entities catches up without resetRequired", async () => {
    const group = await newGroup();
    const expenseId = nextId();
    const categoryId = nextId();
    const beforeCreation = new SimulatedClient(app, owner, group.id);
    const beforeDeletion = new SimulatedClient(app, owner, group.id);

    await beforeCreation.loadSnapshot();
    await send(group.id, [
      categoryUpsert(nextId, categoryId, "Souvenirs"),
      expenseUpsert(nextId, expenseId, {
        ...evenExpense(group.participantId, [group.participantId]),
        categoryId,
      }),
    ]);
    await beforeDeletion.loadSnapshot();
    await send(group.id, [expenseDelete(nextId, expenseId, 1)]);

    const report = await purgeExpiredData(
      {
        db: database.db,
        files: new MediaFiles(TEST_STORAGE_DIR),
      },
      Date.now() + TOMBSTONE_RETENTION_DAYS * MS_PER_DAY + 1,
    );

    expect(report.expenses).toBeGreaterThan(0);
    expect(beforeDeletion.state()).toHaveProperty(`expense:${expenseId}`);
    expect(await beforeCreation.catchUp()).toMatchObject({ resetRequired: false });
    expect(await beforeDeletion.catchUp()).toMatchObject({ resetRequired: false });

    const state = await serverState(group.id);

    expect(state).not.toHaveProperty(`expense:${expenseId}`);
    expect([beforeCreation.state(), beforeDeletion.state()]).toEqual([state, state]);
  });
});

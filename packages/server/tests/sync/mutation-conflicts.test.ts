import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { migrateToLatest } from "../../src/db/migrator";
import { categorySchema } from "../../src/models/categories";
import { expenseSchema } from "../../src/models/expenses";
import { groupSchema } from "../../src/models/groups";
import type { MutationResult } from "../../src/models/mutation-results";
import type { MutationEnvelope } from "../../src/models/mutations";
import { participantSchema } from "../../src/models/participants";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { evenExpense } from "../support/expense-mutations";
import { fixedIdSequence } from "../support/ids";
import {
  applied,
  conflict,
  contiguous,
  insertBatchGroup,
  insertOtherMember,
  mutationOf,
  readSeqs,
  recordingDependencies,
  sendBatch,
  summaries,
} from "../support/mutation-batches";
import type { BatchGroup } from "../support/mutation-batches";
import { mutationBuilders } from "../support/sync-api";

const nextId = fixedIdSequence();

const builders = mutationBuilders(nextId);

/** Result of a mutation alone in its batch. */
function only(results: readonly MutationResult[]): MutationResult {
  const [result] = results;

  if (result === undefined || results.length !== 1) {
    throw new Error(`The batch answered ${results.length} results instead of one.`);
  }

  return result;
}

function weightedExpense(group: BatchGroup, entityId: string, baseRev: number | null): MutationEnvelope {
  return builders.expenseUpsert(
    entityId,
    {
      ...evenExpense(group.aliceId, [group.aliceId]),
      splitMethod: "shares",
      shares: [{ participantId: group.aliceId, weight: 3 }],
    },
    baseRev,
  );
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
      mutationOf("group.update", { mutationId: nextId(), baseRev: 1, title });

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

    await send(group, mutationOf("group.update", { mutationId: nextId(), baseRev: 1, icon: "🏠" }));

    const stale = mutationOf("group.update", { mutationId, baseRev: 1, title: "House" });

    expect(summaries(await send(group, stale))).toEqual([conflict(2)]);
    expect(summaries(await send(group, { ...stale, baseRev: 2 }))).toEqual([applied(3, 2)]);
  });

  test("answers a stale base revision of a participant, a category or an expense with its current version", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const bobId = nextId();
    const categoryId = nextId();
    const expenseId = nextId();

    await send(
      group,
      builders.participantUpsert(bobId, "Bob", null),
      builders.categoryUpsert(categoryId, "Food", null),
      weightedExpense(group, expenseId, null),
      builders.participantUpsert(bobId, "Robert", 1),
      builders.categoryUpsert(categoryId, "Meals", 1),
      weightedExpense(group, expenseId, 1),
    );

    const results = await send(
      group,
      builders.participantUpsert(bobId, "Bobby", 1),
      builders.categoryUpsert(categoryId, "Dinners", 1),
      weightedExpense(group, expenseId, 1),
    );

    expect(summaries(results)).toEqual([conflict(2), conflict(2), conflict(2)]);
    expect(participantSchema.parse(results[0]?.current)).toEqual({
      id: bobId,
      name: "Robert",
      archived: false,
      linked: false,
      rev: 2,
    });
    expect(categorySchema.parse(results[1]?.current)).toMatchObject({ id: categoryId, name: "Meals", rev: 2 });
    expect(expenseSchema.parse(results[2]?.current)).toMatchObject({
      id: expenseId,
      splitMethod: "shares",
      payers: [{ participantId: group.aliceId, amountMinor: 3000 }],
      shares: [{ participantId: group.aliceId, shareMinor: 3000, weight: 3 }],
      rev: 2,
    });
    expect(await readSeqs(database.db, group.groupId)).toEqual(contiguous(6));
  });

  test("answers an upsert without a base revision on an entity that exists with a conflict, never a change", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const result = only(await send(group, builders.participantUpsert(group.aliceId, "Alicia", null)));

    expect(summaries([result])).toEqual([conflict(1)]);
    expect(participantSchema.parse(result.current)).toMatchObject({ name: "Alice", linked: true });
    expect(await readSeqs(database.db, group.groupId)).toEqual([]);
  });

  test("answers the edit of a deleted expense with its tombstone, whatever the base revision", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const expenseId = nextId();

    await send(group, weightedExpense(group, expenseId, null), builders.expenseDelete(expenseId, 1));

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
      builders.participantUpsert(bobId, "Bob", null),
      builders.categoryUpsert(categoryId, "Food", null),
      builders.participantDelete(bobId, 1),
      mutationOf("category.delete", { mutationId: nextId(), entityId: categoryId, baseRev: 1 }),
    );

    const results = await send(
      group,
      builders.participantUpsert(bobId, "Robert", 1),
      builders.categoryUpsert(categoryId, "Meals", 1),
    );

    expect(summaries(results)).toEqual([conflict(null), conflict(null)]);
    expect(results.map((result) => result.current)).toEqual([null, null]);
    expect(await readSeqs(database.db, group.groupId)).toEqual(contiguous(4));
  });

  test("applies the change and the deletion of expenses on the revision they had before their category was deleted", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const categoryId = nextId();
    const [changedId, deletedId] = [nextId(), nextId()];
    const expense = evenExpense(group.aliceId, [group.aliceId]);

    await send(
      group,
      builders.categoryUpsert(categoryId, "Food", null),
      builders.expenseUpsert(changedId, { ...expense, categoryId }, null),
      builders.expenseUpsert(deletedId, { ...expense, categoryId }, null),
    );

    const results = await send(
      group,
      mutationOf("category.delete", { mutationId: nextId(), entityId: categoryId, baseRev: 1 }),
      builders.expenseUpsert(changedId, { ...expense, title: "Supper" }, 1),
      builders.expenseDelete(deletedId, 1),
    );

    expect(summaries(results)).toEqual([applied(null, 4), applied(2, 5), applied(null, 6)]);
  });

  test("applies the pending expenses of another member that still name a deleted category, without a category", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const other = await insertOtherMember(database.db, group, nextId, "Bob");
    const categoryId = nextId();
    const [changedId, createdId] = [nextId(), nextId()];
    const expense = { ...evenExpense(group.aliceId, [group.aliceId]), categoryId };

    await send(
      group,
      builders.categoryUpsert(categoryId, "Food", null),
      builders.expenseUpsert(changedId, expense, null),
      mutationOf("category.delete", { mutationId: nextId(), entityId: categoryId, baseRev: 1 }),
    );

    const results = await send(
      other,
      builders.expenseUpsert(changedId, { ...expense, title: "Supper" }, 1),
      builders.expenseUpsert(createdId, expense, null),
    );
    const stored = await database.db
      .selectFrom("expenses")
      .select(["id", "title", "category_id"])
      .where("group_id", "=", group.groupId)
      .orderBy("id")
      .execute();

    expect(summaries(results)).toEqual([applied(2, 4), applied(1, 5)]);
    expect(stored).toEqual([
      { id: changedId, title: "Supper", category_id: null },
      { id: createdId, title: expense.title, category_id: null },
    ]);
  });

  test("answers a deletion on a stale base revision with a conflict, and the deletion of a deleted expense as applied", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const bobId = nextId();
    const expenseId = nextId();

    await send(
      group,
      builders.participantUpsert(bobId, "Bob", null),
      builders.participantUpsert(bobId, "Robert", 1),
      weightedExpense(group, expenseId, null),
      builders.expenseDelete(expenseId, 1),
    );

    const results = await send(group, builders.participantDelete(bobId, 1), builders.expenseDelete(expenseId, 1));

    expect(summaries(results)).toEqual([conflict(2), applied(null, null)]);
    expect(participantSchema.parse(results[0]?.current)).toMatchObject({ name: "Robert" });
    expect(await readSeqs(database.db, group.groupId)).toEqual(contiguous(4));
  });

  test("leaves no gap for a conflict between two applied mutations, and tells the listener nothing of a conflict alone", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const results = await send(
      group,
      builders.participantUpsert(nextId(), "Bob", null),
      builders.participantUpsert(group.aliceId, "Alicia", 4),
      builders.categoryUpsert(nextId(), "Food", null),
    );
    const dependencies = recordingDependencies(database.db);

    await sendBatch(dependencies, group, [builders.participantUpsert(group.aliceId, "Alicia", 4)]);

    expect(summaries(results)).toEqual([applied(1, 1), conflict(1), applied(1, 2)]);
    expect(await readSeqs(database.db, group.groupId)).toEqual([1, 2]);
    expect(dependencies.advances).toEqual([]);
  });
});

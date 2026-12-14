import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { migrateToLatest } from "../src/db/migrator";
import type { MutationResult } from "../src/models/mutation-results";
import type { MutationEnvelope } from "../src/models/mutations";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { evenExpense } from "./expense-mutations";
import { fixedIdSequence } from "./ids";
import {
  applied,
  conflict,
  insertBatchGroup,
  insertOtherMember,
  mutationOf,
  readSeqs,
  recordingDependencies,
  rejected,
  sendBatch,
  summaries,
} from "./mutation-batches";
import type { BatchGroup } from "./mutation-batches";
import { mutationBuilders } from "./sync-api";

const nextId = fixedIdSequence();

const builders = mutationBuilders(nextId);

describe.each(DATABASE_KINDS)("dependencies within a mutation batch on %s", (kind) => {
  let database: TestDatabase;

  async function send(group: BatchGroup, mutations: readonly MutationEnvelope[]): Promise<MutationResult[]> {
    return await sendBatch(recordingDependencies(database.db), group, mutations);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("rejects every mutation on a participant whose creation the batch rejected, and applies the others", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const duplicateId = nextId();
    const results = await send(group, [
      builders.participantUpsert(duplicateId, "ALICE"),
      builders.expenseUpsert(nextId(), evenExpense(duplicateId, [duplicateId])),
      mutationOf("category.upsert", { mutationId: nextId(), entityId: nextId(), name: "Food", icon: "🍕" }),
      builders.participantUpsert(duplicateId, "Alicia", 1),
      builders.participantDelete(duplicateId, 1),
      builders.expenseUpsert(nextId(), evenExpense(group.aliceId, [group.aliceId])),
    ]);

    expect(summaries(results)).toEqual([
      rejected("name_taken"),
      rejected("invalid_reference"),
      applied(1, 1),
      rejected("invalid_reference"),
      rejected("invalid_reference"),
      applied(1, 2),
    ]);
    expect(await readSeqs(database.db, group.groupId)).toEqual([1, 2]);
  });

  test("rejects the edit and the deletion of an expense whose creation the batch rejected", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const expenseId = nextId();
    const results = await send(group, [
      mutationOf("expense.upsert", {
        mutationId: nextId(),
        entityId: expenseId,
        expense: { ...evenExpense(group.aliceId, [group.aliceId]), currencyCode: "USD" },
      }),
      builders.expenseUpsert(expenseId, evenExpense(group.aliceId, [group.aliceId]), 1),
      mutationOf("expense.delete", { mutationId: nextId(), entityId: expenseId, baseRev: 1 }),
    ]);

    expect(summaries(results)).toEqual([
      rejected("currency_mismatch"),
      rejected("invalid_reference"),
      rejected("invalid_reference"),
    ]);
  });

  test("rejects every mutation on a reimbursement whose creation the batch answered as a possible duplicate", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const bob = await insertOtherMember(database.db, group, nextId, "Bob");
    const bobId = bob.membership.participantId;
    const reimbursementId = nextId();
    const payback = { ...evenExpense(bobId, [group.aliceId], 1500), type: "reimbursement" as const };

    await send(bob, [
      mutationOf("expense.upsert", { mutationId: nextId(), entityId: nextId(), baseSeq: 0, expense: payback }),
    ]);

    const results = await send(group, [
      mutationOf("expense.upsert", { mutationId: nextId(), entityId: reimbursementId, baseSeq: 0, expense: payback }),
      mutationOf("expense.upsert", {
        mutationId: nextId(),
        entityId: reimbursementId,
        baseRev: 1,
        expense: { ...payback, title: "Payback, edited" },
      }),
      mutationOf("expense.delete", { mutationId: nextId(), entityId: reimbursementId, baseRev: 1 }),
    ]);

    expect(summaries(results)).toEqual([
      conflict(null, "possible_duplicate"),
      rejected("invalid_reference"),
      rejected("invalid_reference"),
    ]);
  });

  test("counts a creation rejected for an invalid payload", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const participantId = nextId();
    const results = await send(group, [
      { type: "participant.upsert", mutationId: nextId(), entityId: participantId, name: "" },
      builders.participantUpsert(participantId, "Bob", 1),
    ]);

    expect(summaries(results)).toEqual([rejected("invalid_mutation"), rejected("invalid_reference")]);
  });

  test("counts a rejected creation replayed in a later batch", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const participantId = nextId();
    const creation = builders.participantUpsert(participantId, "Alice");

    await send(group, [creation]);

    const results = await send(group, [creation, builders.participantUpsert(participantId, "Bob", 1)]);

    expect(results.map((result) => [result.status, result.code, result.replayed])).toEqual([
      ["rejected", "name_taken", true],
      ["rejected", "invalid_reference", false],
    ]);
  });

  test("answers a mutation on that entity in another batch as on any missing entity", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const participantId = nextId();

    await send(group, [builders.participantUpsert(participantId, "Alice")]);

    expect(summaries(await send(group, [builders.participantUpsert(participantId, "Bob", 1)]))).toEqual([
      conflict(null),
    ]);
    expect(summaries(await send(group, [builders.participantDelete(participantId, 1)]))).toEqual([applied(null, null)]);
  });

  test("never blocks the entity of a rejected change, which exists", async () => {
    const group = await insertBatchGroup(database.db, nextId);
    const bobId = nextId();
    const results = await send(group, [
      builders.participantUpsert(bobId, "Bob"),
      builders.participantUpsert(bobId, "Alice", 1),
      builders.participantUpsert(bobId, "Robert", 1),
    ]);

    expect(summaries(results)).toEqual([applied(1, 1), rejected("name_taken"), applied(2, 2)]);
  });
});

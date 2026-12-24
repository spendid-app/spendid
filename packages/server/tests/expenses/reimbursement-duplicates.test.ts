import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { migrateToLatest } from "../../src/db/migrator";
import { expenseSchema } from "../../src/models/expenses";
import type { MutationResult } from "../../src/models/mutation-results";
import type { MutationEnvelope } from "../../src/models/mutations";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { evenExpense } from "../support/expense-mutations";
import { insertParticipantRow } from "../support/group-rows";
import { fixedIdSequence } from "../support/ids";
import {
  applied,
  insertBatchGroup,
  insertOtherMember,
  mutationOf,
  possibleDuplicate,
  readSeqs,
  recordingDependencies,
  rejected,
  sendBatch,
  summaries,
} from "../support/mutation-batches";
import type { BatchGroup } from "../support/mutation-batches";

const nextId = fixedIdSequence();

const AMOUNT = 1500;

/**
 * Group of the tests, as two accounts send their batches to it.
 *
 * The member, linked to Alice, records reimbursements; Bob's own account records Bob's.
 */
type PairGroup = {
  /** The group as the member linked to Alice sends its batches. */
  readonly alice: BatchGroup;
  /** The group as the account linked to Bob sends its batches. */
  readonly bob: BatchGroup;
  readonly aliceId: string;
  readonly bobId: string;
};

/** Fields of a reimbursement creation that a test changes. */
type ReimbursementFields = {
  readonly entityId?: string;
  readonly mutationId?: string;
  readonly baseSeq?: number;
};

function reimbursement(payerId: string, payeeId: string, fields: ReimbursementFields = {}): MutationEnvelope {
  return mutationOf("expense.upsert", {
    mutationId: fields.mutationId ?? nextId(),
    entityId: fields.entityId ?? nextId(),
    baseRev: null,
    ...(fields.baseSeq === undefined ? {} : { baseSeq: fields.baseSeq }),
    expense: { ...evenExpense(payerId, [payeeId], AMOUNT), type: "reimbursement", title: "Payback" },
  });
}

describe.each(DATABASE_KINDS)("duplicate reimbursements on %s", (kind) => {
  let database: TestDatabase;

  async function send(group: BatchGroup, ...mutations: MutationEnvelope[]): Promise<MutationResult[]> {
    return await sendBatch(recordingDependencies(database.db), group, mutations);
  }

  async function newPairGroup(): Promise<PairGroup> {
    const alice = await insertBatchGroup(database.db, nextId);
    const bob = await insertOtherMember(database.db, alice, nextId, "Bob");

    return { alice, bob, aliceId: alice.aliceId, bobId: bob.membership.participantId };
  }

  /** Writes a group where Bob's account recorded that Bob paid Alice back, at log number 1. */
  async function groupWithReimbursement(): Promise<[PairGroup, string]> {
    const group = await newPairGroup();
    const reimbursementId = nextId();

    expect(
      summaries(
        await send(group.bob, reimbursement(group.bobId, group.aliceId, { entityId: reimbursementId, baseSeq: 0 })),
      ),
    ).toEqual([applied(1, 1)]);

    return [group, reimbursementId];
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("answers a reimbursement of a pair that another account recorded since baseSeq with possible_duplicate", async () => {
    const [group, reimbursementId] = await groupWithReimbursement();
    const [result] = await send(group.alice, reimbursement(group.bobId, group.aliceId, { baseSeq: 0 }));

    expect(summaries(result === undefined ? [] : [result])).toEqual([possibleDuplicate(1)]);
    expect(expenseSchema.parse(result?.current)).toMatchObject({
      id: reimbursementId,
      type: "reimbursement",
      amountMinor: AMOUNT,
    });
    expect(await readSeqs(database.db, group.alice.groupId)).toEqual([1]);
  });

  test("applies a reimbursement when the other one was created at or before baseSeq", async () => {
    const [group] = await groupWithReimbursement();

    expect(summaries(await send(group.alice, reimbursement(group.bobId, group.aliceId, { baseSeq: 1 })))).toEqual([
      applied(1, 2),
    ]);
  });

  test("applies a reimbursement in the other direction, between other participants, or after a deleted one", async () => {
    const [group, reimbursementId] = await groupWithReimbursement();
    const zoeId = nextId();

    await insertParticipantRow(database.db, group.alice.groupId, { id: zoeId, name: "Zoe" });

    const results = await send(
      group.alice,
      reimbursement(group.aliceId, group.bobId, { baseSeq: 0 }),
      reimbursement(zoeId, group.aliceId, { baseSeq: 0 }),
      mutationOf("expense.delete", { mutationId: nextId(), entityId: reimbursementId, baseRev: 1 }),
      reimbursement(group.bobId, group.aliceId, { baseSeq: 0 }),
    );

    expect(summaries(results)).toEqual([applied(1, 2), applied(1, 3), applied(null, 4), applied(1, 5)]);
  });

  test("ignores an expense between the same participants, which is not a reimbursement", async () => {
    const group = await newPairGroup();

    await send(
      group.bob,
      mutationOf("expense.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        expense: evenExpense(group.bobId, [group.aliceId], AMOUNT),
      }),
    );

    expect(summaries(await send(group.alice, reimbursement(group.bobId, group.aliceId, { baseSeq: 0 })))).toEqual([
      applied(1, 2),
    ]);
  });

  test("applies two partial repayments of a pair that one account records in one batch with the same baseSeq", async () => {
    const group = await newPairGroup();
    const results = await send(
      group.bob,
      reimbursement(group.bobId, group.aliceId, { baseSeq: 0 }),
      reimbursement(group.bobId, group.aliceId, { baseSeq: 0 }),
    );

    expect(summaries(results)).toEqual([applied(1, 1), applied(1, 2)]);
  });

  test("ignores a reimbursement of the pair that the same account recorded in an earlier batch", async () => {
    const [group] = await groupWithReimbursement();

    expect(summaries(await send(group.bob, reimbursement(group.bobId, group.aliceId, { baseSeq: 0 })))).toEqual([
      applied(1, 2),
    ]);
  });

  test("holds the reimbursement whose first log row comes last, even among those of one batch", async () => {
    const group = await newPairGroup();
    const smallerId = nextId();
    const greaterId = nextId();
    const created = await send(
      group.bob,
      reimbursement(group.bobId, group.aliceId, { entityId: greaterId, baseSeq: 0 }),
      reimbursement(group.bobId, group.aliceId, { entityId: smallerId, baseSeq: 0 }),
    );
    const [result] = await send(group.alice, reimbursement(group.bobId, group.aliceId, { baseSeq: 0 }));

    expect(summaries(created)).toEqual([applied(1, 1), applied(1, 2)]);
    expect(expenseSchema.parse(result?.current).id).toBe(smallerId);
  });

  test("applies the duplicate kept by the user, sent again with the same mutationId on the seq of the conflict", async () => {
    const [group] = await groupWithReimbursement();
    const mutationId = nextId();
    const entityId = nextId();

    // The conflict answers the last row of the group, which is not the one of the duplicate.
    await send(group.bob, mutationOf("participant.upsert", { mutationId: nextId(), entityId: nextId(), name: "Zoe" }));

    const first = await send(
      group.alice,
      reimbursement(group.bobId, group.aliceId, { mutationId, entityId, baseSeq: 0 }),
    );
    const kept = await send(
      group.alice,
      reimbursement(group.bobId, group.aliceId, { mutationId, entityId, baseSeq: first[0]?.seq ?? 0 }),
    );

    expect(summaries(first)).toEqual([possibleDuplicate(2)]);
    expect(summaries(kept)).toEqual([applied(1, 3)]);
  });

  test("reports a reimbursement recorded since the answer to the duplicate kept by the user", async () => {
    const [group] = await groupWithReimbursement();
    const kept = { mutationId: nextId(), entityId: nextId() };
    const thirdId = nextId();
    const [first] = await send(group.alice, reimbursement(group.bobId, group.aliceId, { ...kept, baseSeq: 0 }));

    await send(group.bob, reimbursement(group.bobId, group.aliceId, { entityId: thirdId, baseSeq: 1 }));

    const [second] = await send(
      group.alice,
      reimbursement(group.bobId, group.aliceId, { ...kept, baseSeq: first?.seq ?? 0 }),
    );

    expect(summaries(second === undefined ? [] : [second])).toEqual([possibleDuplicate(2)]);
    expect(expenseSchema.parse(second?.current).id).toBe(thirdId);
  });

  test("never checks the edit of a reimbursement", async () => {
    const [group, reimbursementId] = await groupWithReimbursement();

    await send(group.bob, reimbursement(group.bobId, group.aliceId, { baseSeq: 1 }));

    const results = await send(
      group.alice,
      mutationOf("expense.upsert", {
        mutationId: nextId(),
        entityId: reimbursementId,
        baseRev: 1,
        baseSeq: 0,
        expense: { ...evenExpense(group.bobId, [group.aliceId], AMOUNT + 1), type: "reimbursement", title: "Payback" },
      }),
    );

    expect(summaries(results)).toEqual([applied(2, 3)]);
  });

  test("rejects alone the creation of a reimbursement without baseSeq", async () => {
    const group = await newPairGroup();
    const results = await send(
      group.alice,
      reimbursement(group.bobId, group.aliceId),
      reimbursement(group.bobId, group.aliceId, { baseSeq: 0 }),
    );

    expect(summaries(results)).toEqual([rejected("invalid_mutation"), applied(1, 1)]);
  });
});

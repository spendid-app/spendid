import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { migrateToLatest } from "../src/db/migrator";
import { expenseUpsertMutationSchema } from "../src/models/expenses";
import type { ExpenseInput } from "../src/models/expenses";
import type { AppliedUpsert } from "../src/models/mutations";
import { readExpense } from "../src/repositories/expense-reads";
import type { StoredExpense } from "../src/repositories/expense-reads";
import { MutationRejection } from "../src/utils/errors";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { readLog } from "./group-api";
import type { LogRow } from "./group-api";
import { byParticipant, deleteExpense, evenExpense, upsertExpense } from "./expense-mutations";
import { FIXTURE_ACTOR_ID, FIXTURE_NOW, insertBareGroup, insertCategoryRow, insertParticipantRow } from "./group-rows";
import { fixedIdSequence } from "./ids";
import { mutationRejectionOutcome, rejectionOf } from "./rejection";
import type { RejectionOutcome } from "./rejection";

const nextId = fixedIdSequence();

/** A group of the tests, with three active participants. */
type GroupSetup = {
  readonly groupId: string;
  readonly alice: string;
  readonly bob: string;
  readonly carol: string;
};

type LoggedRow = Pick<LogRow, "entity" | "entity_id" | "op" | "actor_user_id" | "created_at"> & {
  readonly summary: unknown;
};

function logged(rows: readonly LogRow[]): LoggedRow[] {
  return rows.map((row) => ({
    entity: row.entity,
    entity_id: row.entity_id,
    op: row.op,
    actor_user_id: row.actor_user_id,
    created_at: row.created_at,
    summary: JSON.parse(row.summary),
  }));
}

describe.each(DATABASE_KINDS)("expense mutations on %s", (kind) => {
  let database: TestDatabase;

  async function participant(groupId: string, name: string, archived = false): Promise<string> {
    const id = nextId();

    await insertParticipantRow(database.db, groupId, {
      id,
      name,
      archived,
    });

    return id;
  }

  async function newGroup(): Promise<GroupSetup> {
    const groupId = nextId();

    await insertBareGroup(database.db, groupId);

    return {
      groupId,
      alice: await participant(groupId, "Alice"),
      bob: await participant(groupId, "Bob"),
      carol: await participant(groupId, "Carol"),
    };
  }

  async function upsert(groupId: string, entityId: string, expense: ExpenseInput): Promise<AppliedUpsert> {
    return await upsertExpense(database.db, groupId, {
      entityId,
      expense,
    });
  }

  async function upsertRejection(
    groupId: string,
    entityId: string,
    expense: ExpenseInput,
  ): Promise<RejectionOutcome | undefined> {
    return mutationRejectionOutcome(await rejectionOf(upsert(groupId, entityId, expense)));
  }

  async function stored(groupId: string, expenseId: string): Promise<StoredExpense | undefined> {
    return await readExpense(database.db, groupId, expenseId);
  }

  async function sharesOf(groupId: string, expenseId: string): Promise<[string, number][]> {
    const expense = await stored(groupId, expenseId);

    return byParticipant(expense?.shares ?? []).map((share) => [share.participantId, share.amount]);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  describe("expense.upsert", () => {
    test("creates an expense at revision 1 with the shares of core and a log row naming its title and amount", async () => {
      const { groupId, alice, bob, carol } = await newGroup();
      const expenseId = nextId();

      expect(await upsert(groupId, expenseId, evenExpense(alice, [carol, bob, alice], 1000))).toEqual({
        rev: 1,
        seq: 1,
      });

      const expense = await stored(groupId, expenseId);

      expect(expense).toMatchObject({
        type: "expense",
        title: "Dinner",
        description: null,
        date: "2026-05-01",
        amountMinor: 1000,
        splitMethod: "even",
        categoryId: null,
        rev: 1,
        deletedAt: null,
        payers: [
          {
            participantId: alice,
            amount: 1000,
          },
        ],
      });
      expect(await sharesOf(groupId, expenseId)).toEqual([
        [alice, 334],
        [bob, 333],
        [carol, 333],
      ]);
      expect(logged(await readLog(database.db, groupId))).toEqual([
        {
          entity: "expense",
          entity_id: expenseId,
          op: "upsert",
          actor_user_id: FIXTURE_ACTOR_ID,
          created_at: FIXTURE_NOW,
          summary: {
            type: "expense",
            title: "Dinner",
            amountMinor: "1000",
          },
        },
      ]);
    });

    test("records its creator and the time of the creation", async () => {
      const { groupId, alice } = await newGroup();
      const expenseId = nextId();

      await upsert(groupId, expenseId, evenExpense(alice, [alice]));

      expect(
        await database.db
          .selectFrom("expenses")
          .select(["created_by", "created_at", "updated_at"])
          .where("group_id", "=", groupId)
          .where("id", "=", expenseId)
          .executeTakeFirst(),
      ).toEqual({
        created_by: FIXTURE_ACTOR_ID,
        created_at: FIXTURE_NOW,
        updated_at: FIXTURE_NOW,
      });
    });

    test("creates an expense paid by several payers", async () => {
      const { groupId, alice, bob, carol } = await newGroup();
      const expenseId = nextId();

      await upsert(groupId, expenseId, {
        ...evenExpense(alice, [alice, bob, carol], 900),
        payers: [
          {
            participantId: alice,
            amountMinor: 600,
          },
          {
            participantId: bob,
            amountMinor: 300,
          },
        ],
      });

      expect(byParticipant((await stored(groupId, expenseId))?.payers ?? [])).toEqual([
        {
          participantId: alice,
          amount: 600,
        },
        {
          participantId: bob,
          amount: 300,
        },
      ]);
    });

    test("recomputes the shares on every edit and names the changed fields in the log", async () => {
      const { groupId, alice, bob, carol } = await newGroup();
      const expenseId = nextId();

      await upsert(groupId, expenseId, evenExpense(alice, [alice, bob, carol], 1000));

      expect(
        await upsert(groupId, expenseId, {
          ...evenExpense(alice, [alice, bob, carol], 2000),
          title: "Dinner and drinks",
        }),
      ).toEqual({
        rev: 2,
        seq: 2,
      });
      expect(await sharesOf(groupId, expenseId)).toEqual([
        [alice, 667],
        [bob, 667],
        [carol, 666],
      ]);
      expect(logged(await readLog(database.db, groupId))[1]?.summary).toEqual({
        type: "expense",
        title: "Dinner and drinks",
        amountMinor: "2000",
        previousAmountMinor: "1000",
        fields: ["title", "amountMinor", "payers", "shares"],
      });
    });

    test("recomputes the shares when an edit changes only the inputs of the split", async () => {
      const { groupId, alice, bob } = await newGroup();
      const expenseId = nextId();

      await upsert(groupId, expenseId, evenExpense(alice, [alice, bob], 1000));
      await upsert(groupId, expenseId, {
        ...evenExpense(alice, [alice, bob], 1000),
        splitMethod: "shares",
        shares: [
          {
            participantId: alice,
            weight: 3,
          },
          {
            participantId: bob,
            weight: 1,
          },
        ],
      });

      expect(await sharesOf(groupId, expenseId)).toEqual([
        [alice, 750],
        [bob, 250],
      ]);
      expect(logged(await readLog(database.db, groupId))[1]?.summary).toEqual({
        type: "expense",
        title: "Dinner",
        amountMinor: "1000",
        fields: ["splitMethod", "shares"],
      });
    });

    test("raises the revision of an edit that changes nothing and logs no changed field", async () => {
      const { groupId, alice, bob } = await newGroup();
      const expenseId = nextId();

      await upsert(groupId, expenseId, evenExpense(alice, [bob, alice]));

      expect(await upsert(groupId, expenseId, evenExpense(alice, [alice, bob]))).toEqual({
        rev: 2,
        seq: 2,
      });
      expect(logged(await readLog(database.db, groupId))[1]?.summary).toEqual({
        type: "expense",
        title: "Dinner",
        amountMinor: "3000",
        fields: [],
      });
    });

    test("accepts a reimbursement with exactly one payer and one payee", async () => {
      const { groupId, alice, bob } = await newGroup();
      const expenseId = nextId();

      await upsert(groupId, expenseId, {
        ...evenExpense(bob, [alice], 500),
        type: "reimbursement",
        title: "Reimbursement",
      });

      expect(await stored(groupId, expenseId)).toMatchObject({
        type: "reimbursement",
        payers: [
          {
            participantId: bob,
            amount: 500,
          },
        ],
        shares: [
          {
            participantId: alice,
            input: 1,
            amount: 500,
          },
        ],
      });
    });

    test("rejects a reimbursement with two payees with the reimbursement rule of core", async () => {
      const { groupId, alice, bob, carol } = await newGroup();

      expect(
        await upsertRejection(groupId, nextId(), {
          ...evenExpense(bob, [alice, carol], 500),
          type: "reimbursement",
        }),
      ).toEqual({
        code: "invalid_mutation",
        detail: "balance.invalid_reimbursement",
      });
    });

    test("rejects amounts that do not sum to the total with split.amounts_sum_mismatch, and writes nothing", async () => {
      const { groupId, alice, bob } = await newGroup();
      const expenseId = nextId();

      expect(
        await upsertRejection(groupId, expenseId, {
          ...evenExpense(alice, [alice, bob], 1000),
          splitMethod: "amounts",
          shares: [
            {
              participantId: alice,
              amountMinor: 600,
            },
            {
              participantId: bob,
              amountMinor: 300,
            },
          ],
        }),
      ).toEqual({
        code: "invalid_mutation",
        detail: "split.amounts_sum_mismatch",
      });
      expect(await stored(groupId, expenseId)).toBeUndefined();
      expect(await readLog(database.db, groupId)).toEqual([]);
    });

    test("rejects an expense in another currency than its group with currency_mismatch and no detail", async () => {
      const { groupId, alice } = await newGroup();

      expect(
        await upsertRejection(groupId, nextId(), {
          ...evenExpense(alice, [alice]),
          currencyCode: "USD",
        }),
      ).toEqual({
        code: "currency_mismatch",
        detail: null,
      });
    });

    test("checks the currency before the rules of core", async () => {
      const { groupId, alice } = await newGroup();

      expect(
        await upsertRejection(groupId, nextId(), {
          ...evenExpense(alice, [alice]),
          currencyCode: "USD",
          splitMethod: "shares",
        }),
      ).toEqual({
        code: "currency_mismatch",
        detail: null,
      });
    });

    test("keeps an archived participant that the previous version holds, and refuses a new reference to one", async () => {
      const { groupId, alice, bob } = await newGroup();
      const dan = await participant(groupId, "Dan");
      const erin = await participant(groupId, "Erin", true);
      const expenseId = nextId();

      await upsert(groupId, expenseId, evenExpense(alice, [alice, dan]));
      await database.db
        .updateTable("participants")
        .set({ archived: true })
        .where("group_id", "=", groupId)
        .where("id", "=", dan)
        .execute();

      expect(await upsert(groupId, expenseId, evenExpense(alice, [alice, bob, dan], 3000))).toMatchObject({ rev: 2 });
      expect(await upsertRejection(groupId, expenseId, evenExpense(alice, [alice, dan, erin]))).toEqual({
        code: "invalid_reference",
        detail: null,
      });
      expect(await upsertRejection(groupId, nextId(), evenExpense(dan, [alice]))).toEqual({
        code: "invalid_reference",
        detail: null,
      });
    });

    test("refuses a participant that the group lacks with invalid_reference before the rules of core", async () => {
      const { groupId, alice } = await newGroup();

      expect(
        await upsertRejection(groupId, nextId(), {
          ...evenExpense(alice, [alice, nextId()]),
          splitMethod: "shares",
        }),
      ).toEqual({
        code: "invalid_reference",
        detail: null,
      });
    });

    test("refuses a category that the group lacks, and accepts one it has", async () => {
      const { groupId, alice } = await newGroup();
      const categoryId = nextId();
      const expenseId = nextId();

      await insertCategoryRow(database.db, groupId, categoryId, "Groceries");

      expect(
        await upsertRejection(groupId, nextId(), {
          ...evenExpense(alice, [alice]),
          categoryId: nextId(),
        }),
      ).toEqual({
        code: "invalid_reference",
        detail: null,
      });

      await upsert(groupId, expenseId, {
        ...evenExpense(alice, [alice]),
        categoryId,
      });

      expect((await stored(groupId, expenseId))?.categoryId).toBe(categoryId);
    });

    test("refuses a creation beyond the limit of live expenses, which a deletion frees", async () => {
      const { groupId, alice } = await newGroup();
      const limits = { expensesPerGroup: 2 };
      const first = nextId();
      const second = nextId();

      async function create(expenseId: string): Promise<AppliedUpsert> {
        return await upsertExpense(
          database.db,
          groupId,
          {
            entityId: expenseId,
            expense: evenExpense(alice, [alice]),
          },
          limits,
        );
      }

      await create(first);
      await create(second);

      const third = {
        entityId: nextId(),
        expense: evenExpense(alice, [alice]),
      };

      expect(mutationRejectionOutcome(await rejectionOf(upsertExpense(database.db, groupId, third, limits)))).toEqual({
        code: "limit_reached",
        detail: null,
      });
      expect(
        await upsertExpense(
          database.db,
          groupId,
          {
            entityId: second,
            expense: evenExpense(alice, [alice], 4000),
          },
          limits,
        ),
      ).toMatchObject({ rev: 2 });

      await deleteExpense(database.db, groupId, first);

      expect(await upsertExpense(database.db, groupId, third, limits)).toMatchObject({ rev: 1 });
    });

    test("stores identifiers sent in uppercase in lowercase, with the same shares as in lowercase", async () => {
      const { groupId, alice, bob, carol } = await newGroup();
      const lowerId = nextId();
      const upperId = nextId();
      const input = evenExpense(alice, [alice, bob, carol], 1000);
      const parsed = expenseUpsertMutationSchema.parse({
        type: "expense.upsert",
        mutationId: nextId(),
        entityId: upperId.toUpperCase(),
        expense: {
          ...input,
          payers: input.payers.map((payer) => ({
            ...payer,
            participantId: payer.participantId.toUpperCase(),
          })),
          shares: input.shares.map((share) => ({ participantId: share.participantId.toUpperCase() })),
        },
      });

      await upsert(groupId, lowerId, input);
      await upsertExpense(database.db, groupId, parsed);

      expect((await stored(groupId, upperId))?.payers).toEqual([
        {
          participantId: alice,
          amount: 1000,
        },
      ]);
      expect(await sharesOf(groupId, upperId)).toEqual(await sharesOf(groupId, lowerId));
    });

    test("never brings a deleted expense back: the batch answers its edit with a conflict first", async () => {
      const { groupId, alice } = await newGroup();
      const expenseId = nextId();

      await upsert(groupId, expenseId, evenExpense(alice, [alice]));
      await deleteExpense(database.db, groupId, expenseId);

      const reason = await rejectionOf(upsert(groupId, expenseId, evenExpense(alice, [alice])));

      expect(reason).toBeInstanceOf(Error);
      expect(reason).not.toBeInstanceOf(MutationRejection);
      expect((await stored(groupId, expenseId))?.deletedAt).toBe(FIXTURE_NOW);
    });
  });

  describe("expense.delete", () => {
    test("deletes logically with a new revision and a log row naming its title and amount", async () => {
      const { groupId, alice, bob } = await newGroup();
      const expenseId = nextId();
      const deletedAt = FIXTURE_NOW + 1000;

      await upsert(groupId, expenseId, evenExpense(alice, [alice, bob], 1000));

      expect(
        await deleteExpense(database.db, groupId, expenseId, {
          actorUserId: FIXTURE_ACTOR_ID,
          now: deletedAt,
        }),
      ).toEqual({ seq: 2 });
      expect(await stored(groupId, expenseId)).toMatchObject({
        rev: 2,
        deletedAt,
        amountMinor: 1000,
      });
      expect(await sharesOf(groupId, expenseId)).toEqual([
        [alice, 500],
        [bob, 500],
      ]);
      expect(logged(await readLog(database.db, groupId))[1]).toEqual({
        entity: "expense",
        entity_id: expenseId,
        op: "delete",
        actor_user_id: FIXTURE_ACTOR_ID,
        created_at: deletedAt,
        summary: {
          type: "expense",
          title: "Dinner",
          amountMinor: "1000",
        },
      });
    });

    test("does nothing for an expense already deleted or that the group never had", async () => {
      const { groupId, alice } = await newGroup();
      const expenseId = nextId();

      await upsert(groupId, expenseId, evenExpense(alice, [alice]));
      await deleteExpense(database.db, groupId, expenseId);

      expect(await deleteExpense(database.db, groupId, expenseId)).toEqual({ seq: null });
      expect(await deleteExpense(database.db, groupId, nextId())).toEqual({ seq: null });
      expect(await readLog(database.db, groupId)).toHaveLength(2);
      expect((await stored(groupId, expenseId))?.rev).toBe(2);
    });
  });
});

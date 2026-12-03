import { expect } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { ExpenseInput } from "../src/models/expenses";
import type { MutationEnvelope } from "../src/models/mutations";
import type { TestAccount } from "./accounts";
import type { TestDatabase } from "./db/databases";
import { ownerGroup } from "./group-api";
import { mutationOf } from "./mutation-batches";
import { categoryUpsert, expenseDelete, expenseUpsert, participantUpsert, postMutations } from "./sync-api";
import type { NextId } from "./sync-api";

/** Group of an owner with something of every kind that an export holds, and the identifiers of its rows. */
export type FilledGroup = {
  readonly groupId: string;
  /** Participant linked to the owner. */
  readonly ownerId: string;
  /** Active participant linked to no account. */
  readonly zoeId: string;
  /** Participant archived after its expenses. */
  readonly yannId: string;
  readonly categoryId: string;
  /** Live expenses: one per split method, then a reimbursement. */
  readonly expenseIds: readonly string[];
  readonly deletedExpenseId: string;
};

/** Participants of the expenses of a filled group. */
type ExpenseParties = Pick<FilledGroup, "ownerId" | "zoeId" | "yannId" | "categoryId">;

function expenseOf(
  fields: Partial<ExpenseInput> & Pick<ExpenseInput, "amountMinor" | "payers" | "shares">,
): ExpenseInput {
  return {
    type: "expense",
    title: "Dinner",
    description: null,
    date: "2026-05-01",
    currencyCode: "EUR",
    splitMethod: "even",
    categoryId: null,
    ...fields,
  };
}

/** One expense per split method, the remainders of the even and percentage splits left to the largest remainder. */
function splitExpenses({ ownerId, zoeId, yannId, categoryId }: ExpenseParties): ExpenseInput[] {
  return [
    expenseOf({
      title: "Groceries",
      amountMinor: 3001,
      payers: [
        {
          participantId: ownerId,
          amountMinor: 3001,
        },
      ],
      shares: [{ participantId: ownerId }, { participantId: zoeId }, { participantId: yannId }],
    }),
    expenseOf({
      title: "Cinema",
      date: "2026-04-12",
      description: "Two tickets",
      splitMethod: "shares",
      amountMinor: 1000,
      payers: [
        {
          participantId: zoeId,
          amountMinor: 1000,
        },
      ],
      shares: [
        {
          participantId: ownerId,
          weight: 1,
        },
        {
          participantId: zoeId,
          weight: 2,
        },
      ],
    }),
    expenseOf({
      title: "Train",
      splitMethod: "percentages",
      amountMinor: 999,
      payers: [
        {
          participantId: ownerId,
          amountMinor: 600,
        },
        {
          participantId: zoeId,
          amountMinor: 399,
        },
      ],
      shares: [
        {
          participantId: ownerId,
          basisPoints: 3333,
        },
        {
          participantId: zoeId,
          basisPoints: 6667,
        },
      ],
    }),
    expenseOf({
      title: "Hotel",
      date: "2026-06-30",
      splitMethod: "amounts",
      categoryId,
      amountMinor: 500,
      payers: [
        {
          participantId: yannId,
          amountMinor: 500,
        },
      ],
      shares: [
        {
          participantId: ownerId,
          amountMinor: 200,
        },
        {
          participantId: zoeId,
          amountMinor: 300,
        },
      ],
    }),
  ];
}

function reimbursementOf(nextId: NextId, entityId: string, { ownerId, zoeId }: ExpenseParties): MutationEnvelope {
  return mutationOf("expense.upsert", {
    mutationId: nextId(),
    entityId,
    baseSeq: 0,
    expense: expenseOf({
      type: "reimbursement",
      title: "Payback",
      amountMinor: 700,
      payers: [
        {
          participantId: zoeId,
          amountMinor: 700,
        },
      ],
      shares: [{ participantId: ownerId }],
    }),
  });
}

/**
 * Creates a group of an owner through the API, with something of every kind that an export holds.
 *
 * The group gets two participants without an account, a category, one expense per split method, a reimbursement and
 * a deleted expense, then one of the participants is archived.
 *
 * @param app - Application to call.
 * @param database - Database of the application.
 * @param owner - Account that creates and fills the group.
 * @param nextId - Source of the identifiers of the rows and of the mutations.
 * @returns The identifiers of the group and of its rows.
 */
export async function fillGroup(
  app: OpenAPIHono,
  database: TestDatabase,
  owner: TestAccount,
  nextId: NextId,
): Promise<FilledGroup> {
  const [group] = await ownerGroup(app, database.db, owner, nextId());
  const parties: ExpenseParties = {
    ownerId: group.participantId,
    zoeId: nextId(),
    yannId: nextId(),
    categoryId: nextId(),
  };
  const expenses = splitExpenses(parties).map((expense) => ({
    id: nextId(),
    expense,
  }));
  const reimbursementId = nextId();
  const deletedExpenseId = nextId();
  const results = await postMutations(app, owner, group.id, [
    participantUpsert(nextId, parties.zoeId, "Zoe"),
    participantUpsert(nextId, parties.yannId, "Yann"),
    categoryUpsert(nextId, parties.categoryId, "Trips"),
    ...expenses.map(({ id, expense }) => expenseUpsert(nextId, id, expense)),
    reimbursementOf(nextId, reimbursementId, parties),
    expenseUpsert(
      nextId,
      deletedExpenseId,
      expenseOf({
        title: "Mistake",
        amountMinor: 100,
        payers: [
          {
            participantId: parties.ownerId,
            amountMinor: 100,
          },
        ],
        shares: [{ participantId: parties.zoeId }],
      }),
    ),
    expenseDelete(nextId, deletedExpenseId, 1),
    mutationOf("participant.upsert", {
      mutationId: nextId(),
      entityId: parties.yannId,
      baseRev: 1,
      name: "Yann",
      archived: true,
    }),
  ]);

  expect(results.map(({ status }) => status)).toEqual(results.map(() => "applied"));

  return {
    groupId: group.id,
    ...parties,
    expenseIds: [...expenses.map(({ id }) => id), reimbursementId],
    deletedExpenseId,
  };
}

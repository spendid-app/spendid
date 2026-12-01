import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import splitFixtures from "../../fixtures/split.json" with { type: "json" };
import { migrateToLatest } from "../src/db/migrator";
import { expenseUpsertMutationSchema } from "../src/models/expenses";
import type { ExpenseUpsert } from "../src/models/expenses";
import { readExpense } from "../src/repositories/expense-reads";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { byParticipant, upsertExpense } from "./expense-mutations";
import { insertBareGroup, insertParticipantRow } from "./group-rows";
import { fixedIdSequence } from "./ids";
import { mutationRejectionOutcome } from "./rejection";
import type { RejectionOutcome } from "./rejection";

type SplitFixtureInput = {
  readonly participantId: string;
  readonly weight?: number;
  readonly basisPoints?: number;
  readonly amount?: string;
};

type SplitFixtureShare = {
  readonly participantId: string;
  readonly amount: string;
};

type SplitFixtureExpectation = { readonly shares: readonly SplitFixtureShare[] } | { readonly error: string };

type SplitFixtureCase = {
  readonly name: string;
  readonly currency: string;
  readonly total: string;
  readonly method: string;
  readonly inputs: readonly SplitFixtureInput[];
  readonly expected: SplitFixtureExpectation;
};

type SplitFixtureFile = {
  readonly cases: readonly SplitFixtureCase[];
};

/** Outcome of a case replayed through the mutation: the stored shares, or the code and detail of the rejection. */
type ReplayOutcome = { readonly shares: readonly SplitFixtureShare[] } | { readonly rejection: RejectionOutcome };

const file: SplitFixtureFile = splitFixtures;

/**
 * Cases whose inputs the schema of the mutation already refuses, before `core` sees them.
 *
 * Their totals, weights, basis points or amounts are out of the bounds of the contract, they have no participant, or
 * their currency is unknown. Every other case reaches `core` through the mutation.
 */
const SCHEMA_REFUSED_CASES: ReadonlySet<string> = new Set([
  "total-2-pow-53-minus-1",
  "zero-weight",
  "zero-total",
  "no-participants",
  "basis-points-out-of-range",
  "negative-amount",
  "weight-above-maximum",
  "unknown-currency",
  "invalid-total-before-no-participants",
  "duplicate-participant-before-weight",
  "weight-before-later-duplicate",
  "basis-points-range-before-sum",
  "negative-amount-before-sum",
]);

/** Currencies of the cases that reach `core`, each with a group of its own. */
const GROUP_CURRENCIES: readonly string[] = ["EUR", "JPY"];

/** Participant who pays the whole total of every case. */
const PAYER_ID = "0190a5c0-0000-7000-8000-00000000f001";

const nextId = fixedIdSequence();

function fixtureParticipantIds(): string[] {
  return [...new Set(file.cases.flatMap((fixture) => fixture.inputs.map((input) => input.participantId)))];
}

function shareBody(input: SplitFixtureInput): Readonly<Record<string, unknown>> {
  return {
    participantId: input.participantId,
    ...(input.weight === undefined ? {} : { weight: input.weight }),
    ...(input.basisPoints === undefined ? {} : { basisPoints: input.basisPoints }),
    ...(input.amount === undefined ? {} : { amountMinor: Number(input.amount) }),
  };
}

function mutationBody(fixture: SplitFixtureCase, expenseId: string): Readonly<Record<string, unknown>> {
  const total = Number(fixture.total);

  return {
    type: "expense.upsert",
    mutationId: nextId(),
    entityId: expenseId,
    expense: {
      type: "expense",
      title: fixture.name,
      date: "2026-05-01",
      amountMinor: total,
      currencyCode: fixture.currency,
      splitMethod: fixture.method,
      payers: [
        {
          participantId: PAYER_ID,
          amountMinor: total,
        },
      ],
      shares: fixture.inputs.map(shareBody),
    },
  };
}

function expectedOutcome(expected: SplitFixtureExpectation): ReplayOutcome {
  if ("shares" in expected) {
    return { shares: expected.shares };
  }

  return {
    rejection: {
      code: "invalid_mutation",
      detail: expected.error,
    },
  };
}

describe("the cases of split.json", () => {
  test("are each refused by the schema or replayed through the mutation", () => {
    const names = new Set(file.cases.map((fixture) => fixture.name));

    expect([...SCHEMA_REFUSED_CASES].filter((name) => !names.has(name))).toEqual([]);
  });

  test.each(
    file.cases.filter((fixture) => SCHEMA_REFUSED_CASES.has(fixture.name)).map((fixture) => [fixture.name, fixture]),
  )("%s is refused by the schema of the mutation and expects an error of core", (_name, fixture) => {
    expect(expenseUpsertMutationSchema.safeParse(mutationBody(fixture, nextId())).success).toBe(false);
    expect(fixture.expected).toHaveProperty("error");
  });
});

describe.each(DATABASE_KINDS)("the cases of split.json replayed through expense.upsert on %s", (kind) => {
  const groupIds = new Map<string, string>();
  let database: TestDatabase;

  async function newFixtureGroup(currency: string): Promise<string> {
    const groupId = nextId();

    await insertBareGroup(database.db, groupId, currency);

    await Promise.all(
      [PAYER_ID, ...fixtureParticipantIds()].map(async (participantId, index) => {
        await insertParticipantRow(database.db, groupId, {
          id: participantId,
          name: `Participant ${index}`,
        });
      }),
    );

    return groupId;
  }

  async function rejectionOfUpsert(groupId: string, mutation: ExpenseUpsert): Promise<RejectionOutcome | undefined> {
    try {
      await upsertExpense(database.db, groupId, mutation);
    } catch (error) {
      const rejection = mutationRejectionOutcome(error);

      if (rejection === undefined) {
        throw error;
      }

      return rejection;
    }

    return undefined;
  }

  async function replay(fixture: SplitFixtureCase): Promise<ReplayOutcome> {
    const groupId = groupIds.get(fixture.currency) ?? "";
    const expenseId = nextId();
    const rejection = await rejectionOfUpsert(
      groupId,
      expenseUpsertMutationSchema.parse(mutationBody(fixture, expenseId)),
    );

    if (rejection !== undefined) {
      return { rejection };
    }

    const expense = await readExpense(database.db, groupId, expenseId);

    return {
      shares: byParticipant(expense?.shares ?? []).map((share) => ({
        participantId: share.participantId,
        amount: String(share.amount),
      })),
    };
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);

    const created = await Promise.all(
      GROUP_CURRENCIES.map(async (currency) => [currency, await newFixtureGroup(currency)] as const),
    );

    for (const [currency, groupId] of created) {
      groupIds.set(currency, groupId);
    }
  });

  afterAll(async () => {
    await database.destroy();
  });

  test.each(
    file.cases.filter((fixture) => !SCHEMA_REFUSED_CASES.has(fixture.name)).map((fixture) => [fixture.name, fixture]),
  )("%s gives the expected shares or code of core", async (_name, fixture) => {
    expect(await replay(fixture)).toEqual(expectedOutcome(fixture.expected));
  });
});

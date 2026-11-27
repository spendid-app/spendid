import { EXPENSE_TYPES } from "@spendid/shared";

import {
  outcomeOf,
  type ParticipantAmount,
  RuleViolation,
  type SettlementCase,
  type SettlementExpectation,
  type SettlementExpense,
  type Transfer,
} from "./fixtures";
import { assertKnownCurrency, assertValidTotal, buildAmount } from "./money";
import { compareUuids, isCanonicalUuid } from "./uuid";

const KNOWN_EXPENSE_TYPES: ReadonlySet<string> = new Set(EXPENSE_TYPES);

type BuiltAmount = {
  readonly participantId: string;
  readonly units: bigint;
};

type BuiltExpense = {
  readonly type: string;
  readonly currency: string;
  readonly total: bigint;
  readonly repeat: bigint;
  readonly payers: readonly BuiltAmount[];
  readonly shares: readonly BuiltAmount[];
};

type Party = {
  readonly participantId: string;
  readonly amount: bigint;
};

function buildExpense(expense: SettlementExpense, groupCurrency: string): BuiltExpense {
  const currency = expense.currency ?? groupCurrency;
  const build = ({ participantId, amount }: ParticipantAmount): BuiltAmount => ({
    participantId,
    units: buildAmount(amount, currency),
  });

  return {
    type: expense.type,
    currency,
    total: buildAmount(expense.total, currency),
    repeat: BigInt(expense.repeat ?? 1),
    payers: expense.payers.map(build),
    shares: expense.shares.map(build),
  };
}

function sumOf(amounts: readonly BuiltAmount[]): bigint {
  return amounts.reduce((sum, { units }) => sum + units, 0n);
}

/** Rules of the payers or of the shares of an expense, with the code of each rule. */
type ParticipantRules = {
  readonly duplicateCode: string;
  readonly isValidAmount: (units: bigint) => boolean;
  readonly invalidAmountCode: string;
};

const PAYER_RULES: ParticipantRules = {
  duplicateCode: "balance.duplicate_payer",
  isValidAmount: (units) => units > 0n,
  invalidAmountCode: "balance.invalid_payer_amount",
};

const SHARE_RULES: ParticipantRules = {
  duplicateCode: "split.duplicate_participant",
  isValidAmount: (units) => units >= 0n,
  invalidAmountCode: "split.negative_amount",
};

function checkParticipants(amounts: readonly BuiltAmount[], rules: ParticipantRules): void {
  const seen = new Set<string>();

  for (const { participantId, units } of amounts) {
    if (!isCanonicalUuid(participantId)) {
      throw new RuleViolation("split.invalid_participant_id");
    }

    if (seen.has(participantId)) {
      throw new RuleViolation(rules.duplicateCode);
    }

    seen.add(participantId);

    if (!rules.isValidAmount(units)) {
      throw new RuleViolation(rules.invalidAmountCode);
    }
  }
}

function isInvalidReimbursement(expense: BuiltExpense): boolean {
  return (
    expense.type === "reimbursement" &&
    (expense.payers.length !== 1 ||
      expense.shares.length !== 1 ||
      expense.payers[0]?.participantId === expense.shares[0]?.participantId)
  );
}

function checkExpense(expense: BuiltExpense, groupCurrency: string): void {
  if (!KNOWN_EXPENSE_TYPES.has(expense.type)) {
    throw new RuleViolation("balance.unknown_expense_type");
  }

  if (expense.currency !== groupCurrency) {
    throw new RuleViolation("money.currency_mismatch");
  }

  assertValidTotal(expense.total);

  if (isInvalidReimbursement(expense)) {
    throw new RuleViolation("balance.invalid_reimbursement");
  }

  checkParticipants(expense.payers, PAYER_RULES);

  if (sumOf(expense.payers) !== expense.total) {
    throw new RuleViolation("balance.payers_sum_mismatch");
  }

  checkParticipants(expense.shares, SHARE_RULES);

  if (sumOf(expense.shares) !== expense.total) {
    throw new RuleViolation("balance.shares_sum_mismatch");
  }
}

function balancesOf(expenses: readonly BuiltExpense[]): Party[] {
  const balances = new Map<string, bigint>();
  const add = (participantId: string, delta: bigint): void => {
    balances.set(participantId, (balances.get(participantId) ?? 0n) + delta);
  };

  for (const expense of expenses) {
    for (const { participantId, units } of expense.payers) {
      add(participantId, units * expense.repeat);
    }

    for (const { participantId, units } of expense.shares) {
      add(participantId, -units * expense.repeat);
    }
  }

  return [...balances]
    .map(([participantId, amount]) => ({
      participantId,
      amount,
    }))
    .toSorted((a, b) => compareUuids(a.participantId, b.participantId));
}

/** Orders the parties by what is left to settle, largest first, then by the smallest UUID bytes. */
function compareByLargestAmount(a: Party, b: Party): number {
  return a.amount === b.amount ? compareUuids(a.participantId, b.participantId) : a.amount > b.amount ? -1 : 1;
}

function greedyPlan(balances: readonly Party[]): Transfer[] {
  let creditors = balances.filter(({ amount }) => amount > 0n);
  let debtors = balances
    .filter(({ amount }) => amount < 0n)
    .map(({ participantId, amount }) => ({
      participantId,
      amount: -amount,
    }));
  const transfers: Transfer[] = [];

  while (creditors.length > 0 && debtors.length > 0) {
    const [creditor, ...otherCreditors] = creditors.toSorted(compareByLargestAmount);
    const [debtor, ...otherDebtors] = debtors.toSorted(compareByLargestAmount);

    if (creditor === undefined || debtor === undefined) {
      break;
    }

    const amount = creditor.amount < debtor.amount ? creditor.amount : debtor.amount;
    const remaining = (party: Party): Party[] =>
      party.amount === amount
        ? []
        : [
            {
              participantId: party.participantId,
              amount: party.amount - amount,
            },
          ];

    transfers.push({
      from: debtor.participantId,
      to: creditor.participantId,
      amount: String(amount),
    });
    creditors = [...otherCreditors, ...remaining(creditor)];
    debtors = [...otherDebtors, ...remaining(debtor)];
  }

  return transfers;
}

function computeSettlement(fixture: SettlementCase): SettlementExpectation {
  const expenses = fixture.expenses.map((expense) => buildExpense(expense, fixture.currency));

  assertKnownCurrency(fixture.currency);

  for (const expense of expenses) {
    checkExpense(expense, fixture.currency);
  }

  const balances = balancesOf(expenses);

  return {
    balances: balances.map(({ participantId, amount }) => ({
      participantId,
      amount: String(amount),
    })),
    transfers: greedyPlan(balances),
  };
}

/**
 * Computes the expected outcome of a settlement case, independently of `core`.
 *
 * Builds every amount as a runner does, checks the rules of `computeBalances` in its order, sums what each participant
 * paid minus what they owe (an expense given `repeat` times counts `repeat` times), then settles the balances
 * greedily: at each step the largest debtor pays the largest creditor the smaller of their two amounts, ties broken by
 * the smallest UUID bytes.
 *
 * @returns The balances sorted by UUID bytes and the transfers in plan order, or the code of the first rule broken.
 */
export function settlementOracle(fixture: SettlementCase): SettlementExpectation {
  return outcomeOf(() => computeSettlement(fixture));
}

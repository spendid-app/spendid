import { EXPENSE_TYPES } from "@spendid/shared";

import { CurrencyMismatchError } from "../money/errors";
import { type Money, toBigIntMinorUnits } from "../money/money";
import { DuplicateParticipantError, InvalidParticipantIdError, NegativeShareAmountError } from "../splits/errors";
import { isCanonicalParticipantId } from "../splits/participants";
import type { ParticipantShare } from "../splits/types";
import { readTotal } from "../splits/validation";
import {
  DuplicatePayerError,
  InvalidPayerAmountError,
  InvalidReimbursementError,
  PayersSumMismatchError,
  SharesSumMismatchError,
  UnknownExpenseTypeError,
} from "./errors";
import type { ExpenseEntry, Payer } from "./types";

/** An amount of one participant in one expense, in minor units. */
interface ParticipantUnits {
  /** Identifier of the participant, in lowercase canonical form. */
  readonly participantId: string;
  /** Number of minor units. */
  readonly units: bigint;
}

/** What each participant paid and owes in one expense, once its rules are checked. */
export interface ExpenseUnits {
  /** The payers, in input order. */
  readonly paid: readonly ParticipantUnits[];
  /** The shares, in input order. */
  readonly owed: readonly ParticipantUnits[];
}

function readIdentifier(participantId: string): string {
  if (!isCanonicalParticipantId(participantId)) {
    throw new InvalidParticipantIdError(participantId);
  }

  return participantId;
}

function readUnits(amount: Money, currency: string): bigint {
  if (amount.currency !== currency) {
    throw new CurrencyMismatchError(currency, amount.currency);
  }

  return toBigIntMinorUnits(amount);
}

function sumUnits(entries: readonly ParticipantUnits[]): bigint {
  let sum = 0n;

  for (const entry of entries) {
    sum += entry.units;
  }

  return sum;
}

function assertReimbursementShape(entry: ExpenseEntry, index: number): void {
  const [payer] = entry.payers;
  const [payee] = entry.shares;

  if (
    entry.payers.length !== 1 ||
    entry.shares.length !== 1 ||
    payer === undefined ||
    payee === undefined ||
    payer.participantId === payee.participantId
  ) {
    throw new InvalidReimbursementError(index);
  }
}

function readPayers(payers: readonly Payer[], index: number, currency: string): ParticipantUnits[] {
  const seen = new Set<string>();
  const paid: ParticipantUnits[] = [];

  for (const payer of payers) {
    const participantId = readIdentifier(payer.participantId);

    if (seen.has(participantId)) {
      throw new DuplicatePayerError(index, participantId);
    }

    seen.add(participantId);

    const units = readUnits(payer.amount, currency);

    if (units <= 0n) {
      throw new InvalidPayerAmountError(index, participantId, units);
    }

    paid.push({
      participantId,
      units,
    });
  }

  return paid;
}

function readShares(shares: readonly ParticipantShare[], currency: string): ParticipantUnits[] {
  const seen = new Set<string>();
  const owed: ParticipantUnits[] = [];

  for (const share of shares) {
    const participantId = readIdentifier(share.participantId);

    if (seen.has(participantId)) {
      throw new DuplicateParticipantError(participantId);
    }

    seen.add(participantId);

    const units = readUnits(share.share, currency);

    if (units < 0n) {
      throw new NegativeShareAmountError(participantId, units);
    }

    owed.push({
      participantId,
      units,
    });
  }

  return owed;
}

/**
 * Checks one expense against the rules of the balances and reads its amounts.
 *
 * Checks run in this order and stop at the first failure: the type, the total (currency, then range), the shape of a
 * reimbursement, each payer then the sum of the payers, each share then the sum of the shares. An empty list of payers
 * or shares sums to zero, below any valid total, so it fails at the sum.
 *
 * @param entry - The expense.
 * @param index - Its position in the list, from 0, for the error messages.
 * @param currency - The currency of the group, already known to be valid.
 * @returns What each payer paid and what each participant owes, in minor units.
 * @throws {BalanceError} If a balance rule is broken (see the error classes).
 * @throws {SplitError} If the total, an identifier or a share breaks a split rule.
 * @throws {CurrencyMismatchError} If an amount is not in the currency of the group.
 * @throws {InvalidAmountError} If an amount was not built by the money module and is not a safe integer.
 */
export function readExpense(entry: ExpenseEntry, index: number, currency: string): ExpenseUnits {
  if (!EXPENSE_TYPES.includes(entry.type)) {
    throw new UnknownExpenseTypeError(index, String(entry.type), EXPENSE_TYPES);
  }

  if (entry.total.currency !== currency) {
    throw new CurrencyMismatchError(currency, entry.total.currency);
  }

  const total = readTotal(entry.total);

  if (entry.type === "reimbursement") {
    assertReimbursementShape(entry, index);
  }

  const paid = readPayers(entry.payers, index, currency);
  const paidSum = sumUnits(paid);

  if (paidSum !== total) {
    throw new PayersSumMismatchError(index, paidSum, total);
  }

  const owed = readShares(entry.shares, currency);
  const owedSum = sumUnits(owed);

  if (owedSum !== total) {
    throw new SharesSumMismatchError(index, owedSum, total);
  }

  return {
    paid,
    owed,
  };
}

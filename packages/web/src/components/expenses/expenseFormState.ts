import type { Expense, Participant } from "@spendid/client";
import { getCurrencyExponent } from "@spendid/core";
import { v7 as uuidv7 } from "uuid";
import { formatDecimalInput } from "../../lib/decimalInput";
import { isReimbursement } from "./expenseList";
import type { SettlementPrefill } from "../../router/names";
import type { LocalGroupView } from "../../sync/projection";
import { SPLIT_METHODS, type ExpenseFormState, type ExpenseType } from "./expenseForm";

/** What the expense form is opened for: a new expense, a copy of one, or an edit of one. */
export type ExpenseFormTarget =
  | { readonly kind: "new"; readonly type: ExpenseType; readonly settles?: SettlementPrefill }
  | { readonly kind: "duplicate"; readonly expenseId: string }
  | { readonly kind: "edit"; readonly expenseId: string };

/** Decimal digits of a percentage in the form, whose smallest unit is a basis point. */
const PERCENT_EXPONENT = 2;

/** The weight a participant gets in a split by shares until the user changes it. */
const DEFAULT_WEIGHT = "1";

/**
 * The participants that the form offers, in the order of the group.
 *
 * Archived participants are not offered for a new expense; an expense being edited keeps those it names.
 *
 * @param view - The group.
 * @param edited - The expense being edited, if any.
 */
export function offeredParticipants(view: LocalGroupView, edited?: Expense): Participant[] {
  const named = new Set(
    [...(edited?.payers ?? []), ...(edited?.shares ?? [])].map(({ participantId }) => participantId),
  );

  return view.participants.filter(({ id, archived }) => !archived || named.has(id));
}

function byParticipant(ids: readonly string[], value: (id: string) => string): Record<string, string> {
  return Object.fromEntries(ids.map((id) => [id, value(id)]));
}

/** The participant of the user when the form offers it, otherwise none: the user chooses who paid. */
function defaultPayer(view: LocalGroupView, offered: readonly string[]): string {
  const { participantId } = view.group;

  return participantId !== null && offered.includes(participantId) ? participantId : "";
}

/** The first participant offered besides the payer; none as long as nobody pays, as the first one may be the payer. */
function defaultRecipient(offered: readonly string[], payerId: string): string {
  return payerId === "" ? "" : (offered.find((id) => id !== payerId) ?? "");
}

/**
 * The form of a new expense: paid by the user, for every participant offered, split evenly, dated today.
 *
 * Nobody pays yet when the user is none of the participants.
 *
 * @param view - The group.
 * @param today - The current date, as the API writes it.
 * @param type - An expense, or a reimbursement from the user to another participant.
 */
export function newExpenseState(view: LocalGroupView, today: string, type: ExpenseType = "expense"): ExpenseFormState {
  const offered = offeredParticipants(view).map(({ id }) => id);
  const payerId = defaultPayer(view, offered);

  return {
    entityId: uuidv7(),
    type,
    title: "",
    amount: "",
    date: today,
    categoryId: null,
    description: "",
    severalPayers: false,
    payerId,
    payers: [],
    payerAmounts: {},
    recipientId: defaultRecipient(offered, payerId),
    splitMethod: "even",
    concerned: offered,
    weights: byParticipant(offered, () => DEFAULT_WEIGHT),
    shareAmounts: {},
    percentages: {},
  };
}

/** What the form of a reimbursement that settles a transfer is filled with, besides who pays and who receives. */
export interface SettlementFields {
  readonly today: string;
  readonly title: string;
  readonly locale: string;
  /** What the transfer amounts to now, `undefined` when the settlement plan no longer holds it. */
  readonly amountMinor: number | undefined;
}

/** The amount field of a reimbursement that settles a transfer, empty when no transfer of the settlement plan matches. */
export function settlementAmountInput(view: LocalGroupView, amountMinor: number | undefined, locale: string): string {
  return amountMinor === undefined
    ? ""
    : formatDecimalInput(amountMinor, getCurrencyExponent(view.group.currencyCode), locale);
}

/**
 * The form of a new reimbursement filled with a transfer of the settlement plan: who pays, who receives, how much.
 *
 * A participant of the transfer that the form does not offer is left to choose, as in an empty form.
 */
export function settlementState(
  view: LocalGroupView,
  settles: SettlementPrefill,
  fields: SettlementFields,
): ExpenseFormState {
  const state = newExpenseState(view, fields.today, "reimbursement");
  const offered = new Set(offeredParticipants(view).map(({ id }) => id));

  return {
    ...state,
    title: fields.title,
    amount: settlementAmountInput(view, fields.amountMinor, fields.locale),
    payerId: offered.has(settles.from) ? settles.from : state.payerId,
    recipientId: offered.has(settles.to) ? settles.to : state.recipientId,
  };
}

/**
 * The form filled with an expense, for the participants offered only.
 *
 * A payer or a recipient left out is not replaced: the form asks for another one, and what several payers paid then
 * falls short of the amount.
 */
function stateOf(view: LocalGroupView, expense: Expense, locale: string, offered: readonly string[]): ExpenseFormState {
  const exponent = getCurrencyExponent(view.group.currencyCode);
  const amountText = (minor: number): string => formatDecimalInput(minor, exponent, locale);
  const kept = new Set(offered);
  const payers = expense.payers.filter(({ participantId }) => kept.has(participantId));
  const shares = expense.shares.filter(({ participantId }) => kept.has(participantId));
  const shareOf = new Map(shares.map((share) => [share.participantId, share]));
  const payerId = payers[0]?.participantId ?? "";
  const recipientId = isReimbursement(expense) ? (shares[0]?.participantId ?? "") : defaultRecipient(offered, payerId);

  return {
    ...newExpenseState(view, expense.date),
    type: isReimbursement(expense) ? "reimbursement" : "expense",
    title: expense.title,
    amount: amountText(expense.amountMinor),
    categoryId: expense.categoryId,
    description: expense.description ?? "",
    severalPayers: expense.payers.length > 1,
    payers: payers.map(({ participantId }) => participantId),
    payerId,
    payerAmounts: Object.fromEntries(
      payers.map(({ participantId, amountMinor }) => [participantId, amountText(amountMinor)]),
    ),
    recipientId,
    splitMethod: isReimbursement(expense) ? "even" : splitMethodOf(expense),
    concerned: isReimbursement(expense) ? [...offered] : shares.map(({ participantId }) => participantId),
    weights: byParticipant(offered, (id) => String(shareOf.get(id)?.weight ?? DEFAULT_WEIGHT)),
    shareAmounts: byParticipant(offered, (id) => {
      const amount = shareOf.get(id)?.inputAmountMinor;

      return amount === undefined ? "" : amountText(amount);
    }),
    percentages: byParticipant(offered, (id) => {
      const basisPoints = shareOf.get(id)?.basisPoints;

      return basisPoints === undefined ? "" : formatDecimalInput(basisPoints, PERCENT_EXPONENT, locale);
    }),
  };
}

/**
 * The split method of an expense, which the form only opens on when this version knows it (`knowsSplitMethod`).
 *
 * @throws {Error} A later server named the split method in a way this version does not know.
 */
function splitMethodOf(expense: Expense): ExpenseFormState["splitMethod"] {
  const method = SPLIT_METHODS.find((known) => known === expense.splitMethod);

  if (method === undefined) {
    throw new Error(`The expense ${expense.id} is split in a way this version does not know.`);
  }

  return method;
}

/** Whether this version knows how an expense is split, so that its form can open on it without changing it. */
export function knowsSplitMethod(expense: Expense): boolean {
  return SPLIT_METHODS.some((known) => known === expense.splitMethod);
}

/**
 * The form that edits an expense, filled with it, under its identifier.
 *
 * @param view - The group.
 * @param expense - The expense.
 * @param locale - Locale the amounts are written in.
 */
export function editedExpenseState(view: LocalGroupView, expense: Expense, locale: string): ExpenseFormState {
  const offered = offeredParticipants(view, expense).map(({ id }) => id);

  return { ...stateOf(view, expense, locale, offered), entityId: expense.id };
}

/**
 * The form of a new expense that copies another one, dated today; archived participants are left out of it.
 *
 * @param view - The group.
 * @param expense - The expense to copy.
 * @param locale - Locale the amounts are written in.
 * @param today - The current date, as the API writes it.
 */
export function duplicatedExpenseState(
  view: LocalGroupView,
  expense: Expense,
  locale: string,
  today: string,
): ExpenseFormState {
  const offered = offeredParticipants(view).map(({ id }) => id);

  return { ...stateOf(view, expense, locale, offered), date: today };
}

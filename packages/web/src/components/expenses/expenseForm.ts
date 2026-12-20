import type { ExpenseInput, Payer } from "@spendid/client";
import { fromBigIntMinorUnits, getCurrencyExponent, MoneyError } from "@spendid/core";
import {
  BASIS_POINTS_BOUNDS,
  MAX_AMOUNT_MINOR,
  PERCENTAGES_TOTAL_BASIS_POINTS,
  SHARE_WEIGHT_BOUNDS,
} from "@spendid/shared";
import { z } from "zod";
import { formatDecimalInput, parseDecimalInput } from "../../lib/decimalInput";
import { formatBasisPoints, formatMinor } from "../../lib/money";
import { computeExpenseShares, computeSplitShares } from "../../sync/expenseShares";

/** Split methods, in the order the form offers them. */
export const SPLIT_METHODS = ["even", "shares", "amounts", "percentages"] as const;

/** Kinds of expense, in the order the form offers them. */
const EXPENSE_TYPES = ["expense", "reimbursement"] as const;

/** An input of each participant, by participant identifier. */
const BY_PARTICIPANT = z.record(z.string(), z.string());

/**
 * The fields of the expense form, as the user types them: every amount is a text of the locale.
 *
 * The rows of the participants are keyed by participant identifier, so that a row keeps what was typed in it while the
 * split method changes. The identifier of the expense is generated once, so that the same form sent twice writes the
 * same expense.
 */
export const EXPENSE_FORM_FIELDS = z.object({
  entityId: z.uuid(),
  type: z.enum(EXPENSE_TYPES),
  title: z.string(),
  amount: z.string(),
  date: z.string(),
  categoryId: z.string().nullable(),
  description: z.string(),
  /** Whether several participants paid, each an amount, rather than one the whole amount. */
  severalPayers: z.boolean(),
  /** The only payer, or who reimburses. */
  payerId: z.string(),
  /** Participants who paid part of the amount when several paid, whatever their order. */
  payers: z.array(z.string()),
  payerAmounts: BY_PARTICIPANT,
  /** Who receives a reimbursement. */
  recipientId: z.string(),
  splitMethod: z.enum(SPLIT_METHODS),
  /** Participants concerned, whatever their order. */
  concerned: z.array(z.string()),
  weights: BY_PARTICIPANT,
  shareAmounts: BY_PARTICIPANT,
  percentages: BY_PARTICIPANT,
});

/** What the expense form holds. */
export type ExpenseFormState = z.output<typeof EXPENSE_FORM_FIELDS>;

/** An expense, or a reimbursement from one participant to another. */
export type ExpenseType = ExpenseFormState["type"];

/** A split method. */
export type SplitMethod = ExpenseFormState["splitMethod"];

/** What the form reads its texts and participants with. */
export interface ExpenseFormContext {
  /** Currency of the group, which every amount is in. */
  readonly currency: string;
  /** Locale the amounts are typed in. */
  readonly locale: string;
  /** Participants the form offers, in their order. */
  readonly participantIds: readonly string[];
}

/** Something wrong in the form: where, and its message as a key of the source locale with its parameters. */
export interface FormIssue {
  /** Path of the field, its parts separated by points (`weights.<participant>`), or a name of the whole split. */
  readonly path: string;
  readonly key: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

/** What the payers and the split of the form give, and what is wrong in them. */
export interface SplitReading {
  readonly payers: readonly Payer[];
  readonly splitMethod: SplitMethod;
  readonly shares: ExpenseInput["shares"];
  readonly issues: readonly FormIssue[];
}

/** Message keys of the errors of the expense form. */
export const EXPENSE_ERROR_KEYS = {
  required: "expenseForm.errors.required",
  titleTooLong: "expenseForm.errors.titleTooLong",
  descriptionTooLong: "expenseForm.errors.descriptionTooLong",
  date: "expenseForm.errors.date",
  amount: "expenseForm.errors.amount",
  amountZero: "expenseForm.errors.amountZero",
  amountTooLarge: "expenseForm.errors.amountTooLarge",
  payer: "expenseForm.errors.payer",
  noPayer: "expenseForm.errors.noPayer",
  payersShort: "expenseForm.errors.payersShort",
  payersOver: "expenseForm.errors.payersOver",
  recipient: "expenseForm.errors.recipient",
  sameRecipient: "expenseForm.errors.sameRecipient",
  noneConcerned: "expenseForm.errors.noneConcerned",
  weight: "expenseForm.errors.weight",
  percentage: "expenseForm.errors.percentage",
  amountsShort: "expenseForm.errors.amountsShort",
  amountsOver: "expenseForm.errors.amountsOver",
  percentagesShort: "expenseForm.errors.percentagesShort",
  percentagesOver: "expenseForm.errors.percentagesOver",
  unsplittable: "expenseForm.errors.unsplittable",
} as const;

/** Paths of the issues that concern the split as a whole rather than one field. */
export const SPLIT_ISSUE_PATHS = { payers: "payers", shares: "shares", concerned: "concerned" } as const;

/** An amount the user is shown as an example of what to type: 42.10 in a currency with cents. */
const EXAMPLE_AMOUNT_UNITS = 4210n;

/** Decimal digits of a percentage typed in the form, so that it reads as basis points. */
const PERCENT_EXPONENT = 2;

/** What reading an amount of the form gives: its minor units, or the issue that keeps it from being one. */
type AmountReading = { readonly minor: number } | { readonly issue: Omit<FormIssue, "path"> };

/**
 * Reads an amount typed in the form as minor units of the currency.
 *
 * @param text - The amount as typed.
 * @param context - Currency and locale of the form.
 * @param allowZero - Whether zero is an amount: an empty text is then zero too.
 */
export function readAmount(text: string, context: ExpenseFormContext, allowZero = false): AmountReading {
  const exponent = getCurrencyExponent(context.currency);

  if (allowZero && text.trim() === "") {
    return { minor: 0 };
  }

  const units = parseDecimalInput(text, exponent, context.locale);

  if (text.trim() === "") {
    return { issue: { key: EXPENSE_ERROR_KEYS.required } };
  }

  if (units === undefined) {
    const example = formatDecimalInput(EXAMPLE_AMOUNT_UNITS, exponent, context.locale);

    return { issue: { key: EXPENSE_ERROR_KEYS.amount, params: { example } } };
  }

  if (units === 0n && !allowZero) {
    return { issue: { key: EXPENSE_ERROR_KEYS.amountZero } };
  }

  try {
    return { minor: fromBigIntMinorUnits(units, context.currency).amount };
  } catch (error) {
    if (!(error instanceof MoneyError)) {
      throw error;
    }

    const max = formatMinor(String(MAX_AMOUNT_MINOR), context.currency, context.locale);

    return { issue: { key: EXPENSE_ERROR_KEYS.amountTooLarge, params: { max } } };
  }
}

/** The total of the form in minor units, `undefined` while it is not a valid amount. */
export function totalOf(state: ExpenseFormState, context: ExpenseFormContext): number | undefined {
  const reading = readAmount(state.amount, context);

  return "minor" in reading ? reading.minor : undefined;
}

/**
 * The issue of a sum that misses its target: what is left to assign, or by how much it goes over.
 *
 * @param remainder - Target minus sum, in the unit of the target.
 * @param format - Writes an amount of that unit.
 */
function remainderIssue(
  path: string,
  remainder: bigint,
  keys: { readonly short: string; readonly over: string },
  format: (value: bigint) => string,
): FormIssue[] {
  if (remainder === 0n) {
    return [];
  }

  return [
    {
      path,
      key: remainder > 0n ? keys.short : keys.over,
      params: { amount: format(remainder > 0n ? remainder : -remainder) },
    },
  ];
}

/** Collects the issues of a reading while it builds its values. */
class IssueList {
  readonly issues: FormIssue[] = [];

  add(path: string, issue: Omit<FormIssue, "path">): void {
    this.issues.push({ path, ...issue });
  }

  addAll(issues: readonly FormIssue[]): void {
    this.issues.push(...issues);
  }
}

function moneyFormat(context: ExpenseFormContext): (value: bigint) => string {
  return (value) => formatMinor(value.toString(), context.currency, context.locale);
}

function offers(context: ExpenseFormContext, participantId: string): boolean {
  return context.participantIds.includes(participantId);
}

/** The payers of several amounts, each participant checked who paid more than zero. */
function severalPayers(
  state: ExpenseFormState,
  context: ExpenseFormContext,
  total: number | undefined,
  list: IssueList,
): Payer[] {
  const payers: Payer[] = [];

  const checked = new Set(state.payers);

  for (const participantId of context.participantIds.filter((id) => checked.has(id))) {
    const reading = readAmount(state.payerAmounts[participantId] ?? "", context, true);

    if ("issue" in reading) {
      list.add(`payerAmounts.${participantId}`, reading.issue);
    } else if (reading.minor > 0) {
      payers.push({ participantId, amountMinor: reading.minor });
    }
  }

  if (payers.length === 0 && list.issues.length === 0) {
    list.add(SPLIT_ISSUE_PATHS.payers, { key: EXPENSE_ERROR_KEYS.noPayer });
  } else if (total !== undefined) {
    const paid = payers.reduce((sum, { amountMinor }) => sum + BigInt(amountMinor), 0n);
    list.addAll(
      remainderIssue(
        SPLIT_ISSUE_PATHS.payers,
        BigInt(total) - paid,
        { short: EXPENSE_ERROR_KEYS.payersShort, over: EXPENSE_ERROR_KEYS.payersOver },
        moneyFormat(context),
      ),
    );
  }

  return payers;
}

function payersOf(
  state: ExpenseFormState,
  context: ExpenseFormContext,
  total: number | undefined,
  list: IssueList,
): Payer[] {
  if (state.type === "expense" && state.severalPayers) {
    return severalPayers(state, context, total, list);
  }

  if (!offers(context, state.payerId)) {
    list.add("payerId", { key: EXPENSE_ERROR_KEYS.payer });

    return [];
  }

  return total === undefined ? [] : [{ participantId: state.payerId, amountMinor: total }];
}

/** Reads a whole number of a bounded range, such as a weight. */
function readWhole(text: string, bounds: { readonly min: number; readonly max: number }): number | undefined {
  const compact = text.trim();

  if (!/^\d+$/u.test(compact)) {
    return undefined;
  }

  const value = BigInt(compact);

  return value >= BigInt(bounds.min) && value <= BigInt(bounds.max) ? Number(value) : undefined;
}

/** Reads a percentage typed in the form as basis points, within their bounds. */
function readBasisPoints(text: string, locale: string): number | undefined {
  const value = parseDecimalInput(text, PERCENT_EXPONENT, locale);

  if (value === undefined || value < BigInt(BASIS_POINTS_BOUNDS.min) || value > BigInt(BASIS_POINTS_BOUNDS.max)) {
    return undefined;
  }

  return Number(value);
}

function weightShares(state: ExpenseFormState, concerned: readonly string[], list: IssueList): ExpenseInput["shares"] {
  return concerned.flatMap((participantId) => {
    const weight = readWhole(state.weights[participantId] ?? "", SHARE_WEIGHT_BOUNDS);

    if (weight === undefined) {
      list.add(`weights.${participantId}`, { key: EXPENSE_ERROR_KEYS.weight, params: SHARE_WEIGHT_BOUNDS });

      return [];
    }

    return [{ participantId, weight }];
  });
}

function amountShares(
  state: ExpenseFormState,
  context: ExpenseFormContext,
  concerned: readonly string[],
  total: number | undefined,
  list: IssueList,
): ExpenseInput["shares"] {
  const shares = concerned.flatMap((participantId) => {
    const reading = readAmount(state.shareAmounts[participantId] ?? "", context, true);

    if ("issue" in reading) {
      list.add(`shareAmounts.${participantId}`, reading.issue);

      return [];
    }

    return [{ participantId, amountMinor: reading.minor }];
  });

  if (total !== undefined && shares.length === concerned.length) {
    const assigned = shares.reduce((sum, { amountMinor }) => sum + BigInt(amountMinor), 0n);
    list.addAll(
      remainderIssue(
        SPLIT_ISSUE_PATHS.shares,
        BigInt(total) - assigned,
        { short: EXPENSE_ERROR_KEYS.amountsShort, over: EXPENSE_ERROR_KEYS.amountsOver },
        moneyFormat(context),
      ),
    );
  }

  return shares;
}

function percentageShares(
  state: ExpenseFormState,
  context: ExpenseFormContext,
  concerned: readonly string[],
  list: IssueList,
): ExpenseInput["shares"] {
  /* A row left empty is not a percentage yet, but the others still tell what is left to split. */
  let typedWrong = false;
  const shares = concerned.flatMap((participantId) => {
    const text = state.percentages[participantId] ?? "";
    const basisPoints = readBasisPoints(text, context.locale);

    if (basisPoints === undefined) {
      const bounds = {
        min: formatBasisPoints(BigInt(BASIS_POINTS_BOUNDS.min), context.locale),
        max: formatBasisPoints(BigInt(BASIS_POINTS_BOUNDS.max), context.locale),
      };
      list.add(`percentages.${participantId}`, { key: EXPENSE_ERROR_KEYS.percentage, params: bounds });
      typedWrong ||= text.trim() !== "";

      return [];
    }

    return [{ participantId, basisPoints }];
  });

  if (!typedWrong) {
    const assigned = shares.reduce((sum, { basisPoints }) => sum + BigInt(basisPoints), 0n);
    list.addAll(
      remainderIssue(
        SPLIT_ISSUE_PATHS.shares,
        BigInt(PERCENTAGES_TOTAL_BASIS_POINTS) - assigned,
        { short: EXPENSE_ERROR_KEYS.percentagesShort, over: EXPENSE_ERROR_KEYS.percentagesOver },
        (value) => formatBasisPoints(value, context.locale),
      ),
    );
  }

  return shares;
}

function sharesOf(
  state: ExpenseFormState,
  context: ExpenseFormContext,
  total: number | undefined,
  list: IssueList,
): ExpenseInput["shares"] {
  if (state.type === "reimbursement") {
    if (!offers(context, state.recipientId)) {
      list.add("recipientId", { key: EXPENSE_ERROR_KEYS.recipient });

      return [];
    }

    if (state.recipientId === state.payerId) {
      list.add("recipientId", { key: EXPENSE_ERROR_KEYS.sameRecipient });
    }

    return [{ participantId: state.recipientId }];
  }

  const chosen = new Set(state.concerned);
  const concerned = context.participantIds.filter((participantId) => chosen.has(participantId));

  if (concerned.length === 0) {
    list.add(SPLIT_ISSUE_PATHS.concerned, { key: EXPENSE_ERROR_KEYS.noneConcerned });

    return [];
  }

  switch (state.splitMethod) {
    case "even":
      return concerned.map((participantId) => ({ participantId }));
    case "shares":
      return weightShares(state, concerned, list);
    case "amounts":
      return amountShares(state, context, concerned, total, list);
    case "percentages":
      return percentageShares(state, context, concerned, list);
    default:
      return unknownMethod(state.splitMethod);
  }
}

function unknownMethod(method: never): never {
  throw new Error(`The split method ${String(method)} is not known.`);
}

/**
 * Reads the payers and the split of the form, and what is wrong in them.
 *
 * A sum that misses the total, or percentages that miss a hundred, is an issue of the whole split, which the form shows
 * while the user types. A reimbursement has one payer, who pays the total, and one participant who receives it.
 */
export function readSplit(state: ExpenseFormState, context: ExpenseFormContext): SplitReading {
  const list = new IssueList();
  const total = totalOf(state, context);
  const payers = payersOf(state, context, total, list);
  const shares = sharesOf(state, context, total, list);
  const splitMethod = state.type === "reimbursement" ? "even" : state.splitMethod;

  return { payers, splitMethod, shares, issues: list.issues };
}

/** The fields of an expense other than its split, as the form schema gives them. */
export interface ExpenseFields {
  readonly type: ExpenseFormState["type"];
  readonly title: string;
  readonly description: string | null;
  readonly date: string;
  readonly categoryId: string | null;
}

/**
 * The expense the form describes, as the server takes it.
 *
 * @param fields - The fields other than the split, already checked.
 * @param amountMinor - The total, already checked.
 * @param split - The split, without issue.
 */
export function expenseInputOf(
  fields: ExpenseFields,
  amountMinor: number,
  split: SplitReading,
  currency: string,
): ExpenseInput {
  return {
    type: fields.type,
    title: fields.title,
    description: fields.description,
    date: fields.date,
    amountMinor,
    currencyCode: currency,
    splitMethod: split.splitMethod,
    categoryId: fields.type === "reimbursement" ? null : fields.categoryId,
    payers: [...split.payers],
    shares: [...split.shares],
  };
}

/** What the split of the form gives each participant concerned, if it can tell yet, and what is wrong in the form. */
export interface SharePreview {
  readonly shares: ReadonlyMap<string, number> | undefined;
  readonly issues: readonly FormIssue[];
}

/** Whether an issue is one of the payers, which leaves the shares as they are. */
function isPayerIssue({ path }: FormIssue): boolean {
  return path.startsWith("payer");
}

/**
 * Computes the shares of the form with `core`, as the server will, while the user types.
 *
 * The shares show while the payers are still wrong, such as several payers who do not pay the whole amount yet.
 *
 * @returns The share of each participant concerned and the issues of the form; no share while the total or the split
 * is invalid.
 */
export function previewShares(state: ExpenseFormState, context: ExpenseFormContext): SharePreview {
  const split = readSplit(state, context);
  const total = totalOf(state, context);
  const payersValid = split.issues.every((issue) => !isPayerIssue(issue));

  if (total === undefined || split.issues.some((issue) => !isPayerIssue(issue))) {
    return { shares: undefined, issues: split.issues };
  }

  const fields: ExpenseFields = {
    type: state.type,
    title: state.title,
    description: null,
    date: state.date,
    categoryId: null,
  };

  try {
    const input = expenseInputOf(fields, total, split, context.currency);
    const shares = payersValid ? computeExpenseShares(input) : computeSplitShares(input);

    return {
      shares: new Map(shares.map(({ participantId, shareMinor }) => [participantId, shareMinor])),
      issues: split.issues,
    };
  } catch {
    return { shares: undefined, issues: [{ path: SPLIT_ISSUE_PATHS.shares, key: EXPENSE_ERROR_KEYS.unsplittable }] };
  }
}

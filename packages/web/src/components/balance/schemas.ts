import { getCurrencyExponent } from "@spendid/core";
import { z } from "zod";
import { formatDecimalInput } from "../../lib/decimalInput";
import type { Translate } from "../auth/schemas";
import { readAmount } from "../expenses/expenseForm";

/** What the amount of a reimbursement is read against. */
export interface ReimbursementContext {
  readonly currency: string;
  /** Locale the amount is typed in. */
  readonly locale: string;
  /** The most the reimbursement may be, in minor units: what the transfer of the settlement plan asks. */
  readonly maxMinor: bigint;
}

/** Message key of an amount larger than the transfer it reimburses. */
const REIMBURSEMENT_OVER_KEY = "balance.errors.amountOver";

const reimbursementFields = z.object({ amount: z.string() });

/** The form schema: the amount as typed, checked, then read as minor units. */
type ReimbursementSchema = z.ZodPipe<
  typeof reimbursementFields,
  z.ZodTransform<number, z.output<typeof reimbursementFields>>
>;

/**
 * The form that marks a transfer of the settlement plan as reimbursed: the amount paid, at most the transfer.
 *
 * @param t - The translator.
 * @param context - Currency, locale and the largest amount allowed.
 */
export function reimbursementSchema(t: Translate, context: ReimbursementContext): ReimbursementSchema {
  const amountContext = { currency: context.currency, locale: context.locale, participantIds: [] };

  /** The message of what is wrong with a typed amount, `undefined` when it is right. */
  function issueOf(amount: string): string | undefined {
    const reading = readAmount(amount, amountContext);

    if ("issue" in reading) {
      return t(reading.issue.key, reading.issue.params ?? {});
    }

    if (BigInt(reading.minor) <= context.maxMinor) {
      return undefined;
    }

    const exponent = getCurrencyExponent(context.currency);

    return t(REIMBURSEMENT_OVER_KEY, { max: formatDecimalInput(context.maxMinor, exponent, context.locale) });
  }

  return reimbursementFields
    .check((payload) => {
      const issue = issueOf(payload.value.amount);

      if (issue !== undefined) {
        payload.issues.push({ code: "custom", input: payload.value.amount, path: ["amount"], message: issue });
      }
    })
    .transform(({ amount }) => {
      const reading = readAmount(amount, amountContext);

      return "minor" in reading ? reading.minor : 0;
    });
}

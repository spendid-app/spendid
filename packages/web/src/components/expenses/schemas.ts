import type { ExpenseInput } from "@spendid/client";
import { DESCRIPTION_LENGTH, EXPENSE_TITLE_LENGTH } from "@spendid/shared";
import { z } from "zod";
import type { Translate } from "../auth/schemas";
import {
  EXPENSE_ERROR_KEYS,
  EXPENSE_FORM_FIELDS,
  expenseInputOf,
  previewShares,
  readAmount,
  readSplit,
  totalOf,
  type ExpenseFormContext,
  type ExpenseFormState,
  type FormIssue,
} from "./expenseForm";

/** The expense that the form writes, under the identifier it was given. */
export interface ExpenseUpsert {
  readonly entityId: string;
  readonly expense: ExpenseInput;
}

/** A day as the API writes it (`2026-12-05`). */
const CALENDAR_DATE = z.iso.date();

/** The fields of the form, checked one by one. */
type ExpenseFormFields = typeof EXPENSE_FORM_FIELDS;

/** The form schema: its fields, checked, then read as the expense to write. */
type ExpenseFormSchema = z.ZodPipe<ExpenseFormFields, z.ZodTransform<ExpenseUpsert, ExpenseFormState>>;

/** Turns an issue of the form into an issue of zod, its message translated. */
function zodIssue(t: Translate, issue: FormIssue, input: unknown): z.core.$ZodRawIssue {
  return { code: "custom", input, path: issue.path.split("."), message: t(issue.key, issue.params ?? {}) };
}

function expenseFormFields(t: Translate, context: ExpenseFormContext): ExpenseFormFields {
  const required = (): string => t(EXPENSE_ERROR_KEYS.required);

  return EXPENSE_FORM_FIELDS.extend({
    title: z
      .string()
      .trim()
      .min(EXPENSE_TITLE_LENGTH.min, { error: required })
      .max(EXPENSE_TITLE_LENGTH.max, {
        error: () => t(EXPENSE_ERROR_KEYS.titleTooLong, { max: EXPENSE_TITLE_LENGTH.max }),
      }),
    amount: z.string().check((payload) => {
      const reading = readAmount(payload.value, context);

      if ("issue" in reading) {
        payload.issues.push({
          code: "custom",
          input: payload.value,
          message: t(reading.issue.key, reading.issue.params ?? {}),
        });
      }
    }),
    date: z.string().refine((date) => CALENDAR_DATE.safeParse(date).success, {
      error: () => t(EXPENSE_ERROR_KEYS.date),
    }),
    description: z
      .string()
      .trim()
      .max(DESCRIPTION_LENGTH.max, {
        error: () => t(EXPENSE_ERROR_KEYS.descriptionTooLong, { max: DESCRIPTION_LENGTH.max }),
      }),
  });
}

/**
 * The form that adds or edits an expense: its fields as typed, checked, then read as the expense the server takes.
 *
 * The payers and the split are checked as the server will check them: their sums, then the shares computed by `core`.
 * The messages are translated when a check fails, so that a change of language applies to the next one.
 *
 * @param t - The translator.
 * @param context - Currency, locale and participants of the form.
 */
export function expenseFormSchema(t: Translate, context: ExpenseFormContext): ExpenseFormSchema {
  return expenseFormFields(t, context)
    .check((payload) => {
      const { issues } = previewShares(payload.value, context);

      for (const issue of issues) {
        payload.issues.push(zodIssue(t, issue, payload.value));
      }
    })
    .transform((values): ExpenseUpsert => {
      const split = readSplit(values, context);
      const amountMinor = totalOf(values, context) ?? 0;
      const fields = { ...values, description: values.description === "" ? null : values.description };

      return { entityId: values.entityId, expense: expenseInputOf(fields, amountMinor, split, context.currency) };
    });
}

import { z } from "@hono/zod-openapi";
import {
  BASIS_POINTS_BOUNDS,
  DESCRIPTION_LENGTH,
  EXPENSE_TITLE_LENGTH,
  EXPENSE_TYPES,
  MAX_AMOUNT_MINOR,
  SHARE_WEIGHT_BOUNDS,
  SPLIT_METHODS,
} from "@spendid/shared";
import { clientIdSchema, currencyCodeSchema, descriptionSchema } from "./fields";

/** Amount of one expense, payer or share, in minor units of the group currency, zero allowed: a share. */
export const minorUnitsSchema = z
  .int()
  .min(0, "The amount must not be negative.")
  .max(MAX_AMOUNT_MINOR, `The amount must be at most ${MAX_AMOUNT_MINOR} minor units.`)
  .openapi("MinorUnits");

/** Strictly positive amount in minor units of the group currency: the total of an expense, or a payer. */
export const positiveMinorUnitsSchema = z
  .int()
  .min(1, "The amount must be at least 1 minor unit.")
  .max(MAX_AMOUNT_MINOR, `The amount must be at most ${MAX_AMOUNT_MINOR} minor units.`)
  .openapi("PositiveMinorUnits");

export const expenseTitleSchema = z
  .string()
  .trim()
  .min(EXPENSE_TITLE_LENGTH.min, `The title must have at least ${EXPENSE_TITLE_LENGTH.min} character.`)
  .max(EXPENSE_TITLE_LENGTH.max, `The title must have at most ${EXPENSE_TITLE_LENGTH.max} characters.`);

/** Participant who paid part of an expense, and how much. */
export const payerSchema = z
  .object({
    participantId: clientIdSchema,
    amountMinor: positiveMinorUnitsSchema,
  })
  .openapi("Payer");

/**
 * Input of one participant of a split, as the client enters it; the server computes the share.
 *
 * Only the field of the split method is read: none for `even`, `weight` for `shares`, `basisPoints` for `percentages`,
 * `amountMinor` for `amounts`. Any other field is refused, so that a client cannot send a computed share.
 */
const shareInputSchema = z
  .strictObject({
    participantId: clientIdSchema,
    weight: z.int().min(SHARE_WEIGHT_BOUNDS.min).max(SHARE_WEIGHT_BOUNDS.max).optional(),
    basisPoints: z.int().min(BASIS_POINTS_BOUNDS.min).max(BASIS_POINTS_BOUNDS.max).optional(),
    amountMinor: minorUnitsSchema.optional(),
  })
  .openapi("ShareInput");

/** Expense or reimbursement as a client enters it: the inputs of its split, never the shares. */
const expenseInputSchema = z
  .object({
    type: z.enum(EXPENSE_TYPES),
    title: expenseTitleSchema,
    description: descriptionSchema.nullable().default(null),
    /** Day of the expense, `YYYY-MM-DD`, without a time zone. */
    date: z.iso.date(),
    amountMinor: positiveMinorUnitsSchema,
    /** Currency the client entered the amounts in, which must be the currency of the group. */
    currencyCode: currencyCodeSchema,
    splitMethod: z.enum(SPLIT_METHODS),
    categoryId: clientIdSchema.nullable().default(null),
    payers: z.array(payerSchema).min(1, "An expense needs at least one payer."),
    shares: z.array(shareInputSchema).min(1, "An expense needs at least one participant concerned."),
  })
  .openapi("ExpenseInput");

/** Expense or reimbursement as a client enters it: the inputs of its split, never the shares. */
export type ExpenseInput = z.infer<typeof expenseInputSchema>;

/** Creation or change of an expense, sent through the mutations of the group. */
export const expenseUpsertMutationSchema = z
  .object({
    type: z.literal("expense.upsert"),
    mutationId: z.uuid(),
    /** Expense to create or change, with the identifier the client generated. */
    entityId: clientIdSchema,
    /** `rev` of the expense that the client edited, `null` or left out for a creation. */
    baseRev: z.int().min(1).nullable().optional(),
    /** Last number of the group log known to the client, which tells a duplicate reimbursement apart. */
    baseSeq: z.int().min(0).optional(),
    expense: expenseInputSchema,
  })
  .superRefine(function requireBaseSeqOfReimbursement(mutation, context): void {
    const isCreation = mutation.baseRev === null || mutation.baseRev === undefined;

    if (isCreation && mutation.expense.type === "reimbursement" && mutation.baseSeq === undefined) {
      context.addIssue({
        code: "custom",
        path: ["baseSeq"],
        message: "The creation of a reimbursement needs the last number of the group log the client knows.",
      });
    }
  })
  .openapi("ExpenseUpsertMutation");

/** Creation or change of an expense, sent through the mutations of the group. */
type ExpenseUpsertMutation = z.infer<typeof expenseUpsertMutationSchema>;

/** What an `expense.upsert` writes: the expense and the inputs of its split. */
export type ExpenseUpsert = Pick<ExpenseUpsertMutation, "entityId" | "expense">;

/** Fields of an expense other than its payers and shares, named as in the API. */
export type ExpenseFields = Pick<
  ExpenseInput,
  "type" | "title" | "description" | "date" | "amountMinor" | "splitMethod" | "categoryId"
>;

/** Participant who pays or owes part of an expense, as its log row reads it. */
type LoggedPart = {
  readonly participantId: string;
};

/**
 * What the activity feed shows of an expense: its identifier, kind, title and amount, and who takes part in it.
 *
 * The payers and shares only serve to name the payer and the payee of a reimbursement.
 */
export type LoggedExpense = Pick<ExpenseFields, "type" | "title" | "amountMinor"> & {
  readonly id: string;
  readonly payers: readonly LoggedPart[];
  readonly shares: readonly LoggedPart[];
};

/** Payer of an expense as the server stores it. */
export type StoredPayer = {
  readonly participantId: string;
  /** Amount paid, in minor units, strictly positive. */
  readonly amount: number;
};

/** Share of an expense as the server stores it: the input the client entered and the share the server computed. */
export type StoredShare = {
  readonly participantId: string;
  /** Weight, basis points or amount entered, depending on the split method; 1 for an even split. */
  readonly input: number;
  /** Share owed, in minor units, computed by the server; zero allowed. */
  readonly amount: number;
};

/** Payers and shares of an expense as the server stores them; each sums to the amount of the expense. */
export type ExpenseParts = {
  readonly payers: readonly StoredPayer[];
  readonly shares: readonly StoredShare[];
};

/**
 * Share of an expense as the clients read it: the share the server computed, and the input entered for it.
 *
 * The input is the field of the split method: `weight` for `shares`, `basisPoints` for `percentages`,
 * `inputAmountMinor` for `amounts`, none for `even`.
 */
const shareSchema = z
  .object({
    participantId: z.uuid(),
    shareMinor: minorUnitsSchema,
    weight: z.int().min(SHARE_WEIGHT_BOUNDS.min).max(SHARE_WEIGHT_BOUNDS.max).optional(),
    basisPoints: z.int().min(BASIS_POINTS_BOUNDS.min).max(BASIS_POINTS_BOUNDS.max).optional(),
    inputAmountMinor: minorUnitsSchema.optional(),
  })
  .openapi("Share");

/** Share of an expense as the clients read it: the share the server computed, and the input entered for it. */
export type Share = z.infer<typeof shareSchema>;

/** Live expense or reimbursement as the clients read it, with its payers and the shares the server computed. */
export const expenseSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(EXPENSE_TYPES),
    title: z.string().min(EXPENSE_TITLE_LENGTH.min).max(EXPENSE_TITLE_LENGTH.max),
    description: z.string().max(DESCRIPTION_LENGTH.max).nullable(),
    date: z.iso.date(),
    amountMinor: positiveMinorUnitsSchema,
    splitMethod: z.enum(SPLIT_METHODS),
    categoryId: z.uuid().nullable(),
    payers: z.array(payerSchema).min(1),
    shares: z.array(shareSchema).min(1),
    rev: z.int().min(1),
    /** Account that created the expense, or imported its group; `null` once that account is deleted. */
    createdBy: z.uuid().nullable(),
    /** Time of the creation of the expense. */
    createdAt: z.iso.datetime(),
    /** Time of the last change of the expense, its creation until it is edited. */
    updatedAt: z.iso.datetime(),
  })
  .openapi("Expense");

/** Live expense or reimbursement as the clients read it, with its payers and the shares the server computed. */
export type Expense = z.infer<typeof expenseSchema>;

/** Logical deletion of an expense, sent through the mutations of the group. */
export const expenseDeleteMutationSchema = z
  .object({
    type: z.literal("expense.delete"),
    mutationId: z.uuid(),
    entityId: clientIdSchema,
    baseRev: z.int().min(1),
  })
  .openapi("ExpenseDeleteMutation");

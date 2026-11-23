/** Kinds of expense: a reimbursement has one payer and one payee and is excluded from category statistics. */
export const EXPENSE_TYPES = ["expense", "reimbursement"] as const;

/** Kind of an expense, one of {@link EXPENSE_TYPES}. */
export type ExpenseType = (typeof EXPENSE_TYPES)[number];

/** Split methods of an expense, frozen. */
export const SPLIT_METHODS = Object.freeze(["even", "shares", "amounts", "percentages"] as const);

/**
 * Split method of an expense, one of {@link SPLIT_METHODS}.
 *
 * - `even`: every participant weighs the same;
 * - `shares`: integer weights;
 * - `percentages`: basis points that sum to 10,000;
 * - `amounts`: the amount of each participant is given and their sum equals the total.
 */
export type SplitMethod = (typeof SPLIT_METHODS)[number];

/**
 * Kinds of expense: a reimbursement has one payer and one payee and is excluded from category statistics
 * (`expenses.type` in `docs/dev/plan/schema.sql`, "Reimbursement" in `functional.md`).
 */
export const EXPENSE_TYPES = ["expense", "reimbursement"] as const;

/** Kind of an expense, one of {@link EXPENSE_TYPES}. */
export type ExpenseType = (typeof EXPENSE_TYPES)[number];

/**
 * Split methods of an expense (`expenses.split_method` in `docs/dev/plan/schema.sql`, "Splitting" in
 * `functional.md`).
 */
export const SPLIT_METHODS = ["even", "shares", "amounts", "percentages"] as const;

/** Split method of an expense, one of {@link SPLIT_METHODS}. */
export type SplitMethod = (typeof SPLIT_METHODS)[number];

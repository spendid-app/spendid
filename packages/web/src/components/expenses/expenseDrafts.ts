import { z } from "zod";
import { EXPENSE_DRAFT_KEY_PREFIX, EXPENSE_DRAFT_VERSION } from "../../config/expenses";
import { EXPENSE_FORM_FIELDS, type ExpenseFormState, type ExpenseType } from "./expenseForm";

/** What the expense form was opened for: a new expense, a copy of one, or an edit of one. */
export type ExpenseDraftTarget =
  | { readonly kind: "new"; readonly type: ExpenseType }
  | { readonly kind: "duplicate"; readonly expenseId: string }
  | { readonly kind: "edit"; readonly expenseId: string };

const STORED_DRAFT = z.object({ version: z.literal(EXPENSE_DRAFT_VERSION), state: EXPENSE_FORM_FIELDS });

/** Key of the browser storage of the draft of a form of a group. */
function draftKeyOf(groupId: string, target: ExpenseDraftTarget): string {
  const subject = target.kind === "new" ? `new:${target.type}` : `${target.kind}:${target.expenseId}`;

  return `${EXPENSE_DRAFT_KEY_PREFIX}:${groupId}:${subject}`;
}

/**
 * Reads the draft of a form, kept while the page was closed.
 *
 * @returns The fields of the form, or `undefined` when no draft is kept, or one of another version or shape.
 */
export function readExpenseDraft(groupId: string, target: ExpenseDraftTarget): ExpenseFormState | undefined {
  const stored = localStorage.getItem(draftKeyOf(groupId, target));

  if (stored === null) {
    return undefined;
  }

  try {
    const draft = STORED_DRAFT.safeParse(JSON.parse(stored));

    return draft.success ? draft.data.state : undefined;
  } catch {
    return undefined;
  }
}

/** Keeps the draft of a form in the browser storage, so that it survives closing the page. */
export function saveExpenseDraft(groupId: string, target: ExpenseDraftTarget, state: ExpenseFormState): void {
  localStorage.setItem(draftKeyOf(groupId, target), JSON.stringify({ version: EXPENSE_DRAFT_VERSION, state }));
}

/** Forgets the draft of a form, once it is saved or given up. */
export function removeExpenseDraft(groupId: string, target: ExpenseDraftTarget): void {
  localStorage.removeItem(draftKeyOf(groupId, target));
}

/** Forgets every draft of the expense form, as the session that wrote them ends. */
export function removeAllExpenseDrafts(): void {
  const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index));

  for (const key of keys) {
    if (key?.startsWith(`${EXPENSE_DRAFT_KEY_PREFIX}:`) === true) {
      localStorage.removeItem(key);
    }
  }
}

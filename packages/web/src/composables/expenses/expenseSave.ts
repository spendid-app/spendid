import type { ExpenseUpsert } from "../../components/expenses/schemas";
import { useApiErrorStore } from "../../stores/apiErrors";
import { useGroupWrites } from "../groups/localGroup";

/**
 * Gives what writes an expense of a group, new or edited, through its outbox.
 *
 * The local copy shows the expense at once, before the server answers; a failure is reported as any other.
 *
 * @returns A function that writes the expense and tells whether it was written.
 */
export function useExpenseSave(groupId: string): (upsert: ExpenseUpsert) => Promise<boolean> {
  const { write } = useGroupWrites(groupId);
  const errors = useApiErrorStore();

  return async function saveExpense({ entityId, expense }: ExpenseUpsert): Promise<boolean> {
    try {
      await write({ type: "expense.upsert", entityId, expense });

      return true;
    } catch (error) {
      errors.report(error);

      return false;
    }
  };
}

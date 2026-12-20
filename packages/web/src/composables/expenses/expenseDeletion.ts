import { useApiErrorStore } from "../../stores/apiErrors";
import { useGroupWrites } from "../groups/localGroup";

/**
 * Gives what deletes an expense of a group, through its outbox.
 *
 * The local copy no longer holds the expense before the server answers; a failure is reported as any other.
 */
export function useExpenseDeletion(groupId: string): (expenseId: string) => Promise<void> {
  const { write } = useGroupWrites(groupId);
  const errors = useApiErrorStore();

  return async function deleteExpense(expenseId: string): Promise<void> {
    try {
      await write({ type: "expense.delete", entityId: expenseId });
    } catch (error) {
      errors.report(error);
    }
  };
}

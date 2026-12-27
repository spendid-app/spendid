import type { Expense } from "@spendid/client";
import { shallowRef, type ShallowRef } from "vue";
import type { ExpenseFocus } from "./expenseFocus";
import { useExpenseWrites } from "./expenseWrites";

/** The deletion of an expense, from the question to what takes the focus of the row that is gone. */
interface ExpenseDeletion {
  /** The expense whose deletion waits for a confirmation. */
  deleting: ShallowRef<Expense | undefined>;
  ask: (expense: Expense) => void;
  /** Deletes an expense, once confirmed. */
  remove: (expenseId: string) => Promise<void>;
  /** Gives the focus to the expense beside the deleted one, once the dialog that deleted it is closed. */
  onClosed: (event: Event) => void;
}

/**
 * Deletes the expenses of a group, and gives the focus of a deleted one to the next one, or else to the previous one.
 *
 * @param groupId - The group, which a deletion under way still writes into once the screen is left.
 * @param focusOfList - The focus of the list on the screen, `undefined` without one.
 */
export function useExpenseDeletion(groupId: string, focusOfList: () => ExpenseFocus | undefined): ExpenseDeletion {
  const { remove: removeExpense } = useExpenseWrites(groupId);
  const deleting = shallowRef<Expense>();
  /** Identifier of the expense that takes the focus of the one being deleted. */
  let successor: string | undefined;

  return {
    deleting,
    ask(expense): void {
      deleting.value = expense;
    },
    async remove(expenseId): Promise<void> {
      successor = focusOfList()?.successorOf(expenseId);
      await removeExpense(expenseId);
    },
    onClosed(event): void {
      if (successor !== undefined && focusOfList()?.focusExpense(successor) === true) {
        event.preventDefault();
      }

      successor = undefined;
    },
  };
}

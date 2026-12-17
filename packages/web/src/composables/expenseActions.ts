import type { DropdownMenuItem } from "@nuxt/ui";
import type { Expense } from "@spendid/client";
import { useI18n } from "vue-i18n";
import { appIcons } from "../config/icons";
import { expenseDuplicateLocation, expenseEditLocation } from "../router/names";

/** What the menu of an expense offers, in groups that it separates. */
type ExpenseMenu = DropdownMenuItem[][];

/** Gives the menu of an expense of the list: edit or duplicate it, or ask to delete it. */
export function useExpenseActions(
  groupId: string,
  askToDelete: (expense: Expense) => void,
): (expense: Expense) => ExpenseMenu {
  const { t } = useI18n();

  return function menuOf(expense: Expense): ExpenseMenu {
    return [
      [
        { label: t("expense.edit"), icon: appIcons.editExpense, to: expenseEditLocation(groupId, expense.id) },
        {
          label: t("expense.duplicate"),
          icon: appIcons.duplicateExpense,
          to: expenseDuplicateLocation(groupId, expense.id),
        },
      ],
      [
        {
          label: t("expense.delete"),
          icon: appIcons.deleteExpense,
          color: "error",
          onSelect: (): void => askToDelete(expense),
        },
      ],
    ];
  };
}

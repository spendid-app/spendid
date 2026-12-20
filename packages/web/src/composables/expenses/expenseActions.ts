import type { DropdownMenuItem } from "@nuxt/ui";
import type { Expense } from "@spendid/client";
import { computed, type ComputedRef } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter, type RouteLocationRaw } from "vue-router";
import { appIcons } from "../../config/icons";
import { expenseDuplicateLocation, expenseEditLocation } from "../../router/names";

/** Something to do with an expense. */
type ExpenseActionKey = "edit" | "duplicate" | "delete";

/** How an action shows, the same for every expense. */
interface ExpenseAction {
  key: ExpenseActionKey;
  label: string;
  icon: string;
  /** It destroys something, and shows so. */
  destructive: boolean;
}

/** What the menu of an expense offers, in groups that it separates. */
type ExpenseMenu = DropdownMenuItem[][];

/** The actions on an expense of the list, as buttons or as a menu. */
interface ExpenseActions {
  /** The actions, written once for the whole list rather than for each row. */
  actions: ComputedRef<readonly ExpenseAction[]>;
  run: (key: ExpenseActionKey, expense: Expense) => Promise<void>;
  menuOf: (expense: Expense) => ExpenseMenu;
}

/** Gives the actions on an expense of the list: edit or duplicate it, or ask to delete it. */
export function useExpenseActions(groupId: string, askToDelete: (expense: Expense) => void): ExpenseActions {
  const { t } = useI18n();
  const router = useRouter();

  const actions = computed((): ExpenseAction[] => [
    { key: "edit", label: t("expense.edit"), icon: appIcons.editExpense, destructive: false },
    { key: "duplicate", label: t("expense.duplicate"), icon: appIcons.duplicateExpense, destructive: false },
    { key: "delete", label: t("expense.delete"), icon: appIcons.deleteExpense, destructive: true },
  ]);

  /** The screen that editing or duplicating an expense opens. */
  function screenOf(key: Exclude<ExpenseActionKey, "delete">, expense: Expense): RouteLocationRaw {
    return key === "edit" ? expenseEditLocation(groupId, expense.id) : expenseDuplicateLocation(groupId, expense.id);
  }

  async function run(key: ExpenseActionKey, expense: Expense): Promise<void> {
    if (key === "delete") {
      askToDelete(expense);

      return;
    }

    await router.push(screenOf(key, expense));
  }

  function menuItemOf({ key, label, icon, destructive }: ExpenseAction, expense: Expense): DropdownMenuItem {
    if (key === "delete") {
      return { label, icon, color: destructive ? "error" : undefined, onSelect: (): void => askToDelete(expense) };
    }

    return { label, icon, to: screenOf(key, expense) };
  }

  return {
    actions,
    run,
    menuOf: (expense) =>
      [false, true].map((destructive) =>
        actions.value
          .filter((action) => action.destructive === destructive)
          .map((action) => menuItemOf(action, expense)),
      ),
  };
}

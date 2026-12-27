import type { DropdownMenuItem } from "@nuxt/ui";
import type { Expense } from "@spendid/client";
import { computed, type ComputedRef } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter, type RouteLocationRaw } from "vue-router";
import { useShortcutHints, useShortcuts, type ShortcutHint } from "../shell/shortcuts";
import { appIcons } from "../../config/icons";
import type { ShortcutName } from "../../config/shortcuts";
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
  /** How its shortcut shows, `undefined` where it does not. */
  hint: ShortcutHint | undefined;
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

interface ExpenseActionsOptions {
  groupId: string;
  askToDelete: (expense: Expense) => void;
  /** The expense that has the focus, on which the shortcuts act. */
  focusedExpense: () => Expense | undefined;
}

/** The shortcut of each action. */
const ACTION_SHORTCUTS = {
  edit: "editExpense",
  duplicate: "duplicateExpense",
  delete: "deleteExpense",
} as const satisfies Record<ExpenseActionKey, ShortcutName>;

/** Gives the actions on an expense of the list, with their shortcuts: edit or duplicate it, or ask to delete it. */
export function useExpenseActions({ groupId, askToDelete, focusedExpense }: ExpenseActionsOptions): ExpenseActions {
  const { t } = useI18n();
  const router = useRouter();
  const hintOf = useShortcutHints();

  const actions = computed((): ExpenseAction[] => [
    {
      key: "edit",
      label: t("expense.edit"),
      icon: appIcons.editExpense,
      destructive: false,
      hint: hintOf(ACTION_SHORTCUTS.edit),
    },
    {
      key: "duplicate",
      label: t("expense.duplicate"),
      icon: appIcons.duplicateExpense,
      destructive: false,
      hint: hintOf(ACTION_SHORTCUTS.duplicate),
    },
    {
      key: "delete",
      label: t("expense.delete"),
      icon: appIcons.deleteExpense,
      destructive: true,
      hint: hintOf(ACTION_SHORTCUTS.delete),
    },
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

  function runOnFocused(key: ExpenseActionKey): void {
    const expense = focusedExpense();

    if (expense !== undefined) {
      void run(key, expense);
    }
  }

  useShortcuts(
    {
      [ACTION_SHORTCUTS.edit]: () => runOnFocused("edit"),
      [ACTION_SHORTCUTS.duplicate]: () => runOnFocused("duplicate"),
      [ACTION_SHORTCUTS.delete]: () => runOnFocused("delete"),
    },
    { when: () => focusedExpense() !== undefined },
  );

  function menuItemOf({ key, label, icon, destructive, hint }: ExpenseAction, expense: Expense): DropdownMenuItem {
    const kbds = hint?.keys ?? [];

    if (key === "delete") {
      return {
        label,
        icon,
        kbds,
        color: destructive ? "error" : undefined,
        onSelect: (): void => askToDelete(expense),
      };
    }

    return { label, icon, kbds, to: screenOf(key, expense) };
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

import { toValue, type MaybeRefOrGetter } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import { HIDDEN_EXPENSE_TOAST_ID } from "../../config/toasts";
import { knownFilters, type FilterableExpense } from "../../domain/expenses/expenseFilters";
import { readExpenseFilters } from "../../domain/expenses/expenseQuery";
import { listsExpenses } from "../../router/groupScreen";
import { groupSectionLocation } from "../../router/names";
import { pageLoaded } from "../../router/pages";
import type { LocalGroupView } from "../../sync/projection";
import { useLayout } from "../shell/layout";
import { useToasts } from "../shell/toasts";
import { useExpenseFilter } from "./expenseFilters";

/**
 * Tells that an expense just saved is one that the filters of the list hide, and offers to show them all.
 *
 * It would otherwise look lost. The filters are those of the page under the form.
 */
export function useHiddenExpenseToast(view: MaybeRefOrGetter<LocalGroupView>): (expense: FilterableExpense) => void {
  const { t } = useI18n();
  const page = useRoute();
  const router = useRouter();
  const layout = useLayout();
  const expenseFilter = useExpenseFilter(view);
  const { showToast } = useToasts();

  return function tellWhenHidden(expense): void {
    const group = toValue(view);
    const filters = knownFilters(readExpenseFilters(page.query), group);

    if (!listsExpenses(page, layout.value) || expenseFilter.value.filter([expense], filters).length > 0) {
      return;
    }

    showToast({
      type: "info",
      id: HIDDEN_EXPENSE_TOAST_ID,
      title: t("toasts.expenseHidden.title"),
      action: {
        label: t("toasts.expenseHidden.showAll"),
        run: () => void pageLoaded(router.push(groupSectionLocation(group.group.id, "expenses"))),
      },
    });
  };
}

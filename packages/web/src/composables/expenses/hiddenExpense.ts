import { toValue, type MaybeRefOrGetter } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter, type RouteLocationRaw } from "vue-router";
import { HIDDEN_EXPENSE_TOAST_ID } from "../../config/toasts";
import { knownFilters, type FilterableExpense } from "../../domain/expenses/expenseFilters";
import { keptListQuery, readExpenseListState, withoutFilters } from "../../domain/expenses/expenseQuery";
import { listsExpenses } from "../../router/groupScreen";
import { groupSectionLocation } from "../../router/names";
import { pageLoaded } from "../../router/pages";
import type { LocalGroupView } from "../../sync/projection";
import { useLayout } from "../shell/layout";
import { afterClosing } from "../shell/overlayHistory";
import { useToasts } from "../shell/toasts";
import { useToday } from "../shell/today";
import { useExpenseFilter } from "./expenseFilters";

/** Closes the form of an expense just saved, then tells when the list hides the expense. */
type CloseSavedForm = (expense: FilterableExpense, close: () => void) => Promise<void>;

/**
 * Tells that an expense just saved is one that the filters of the list hide, and offers to show them all.
 *
 * It would otherwise look lost. The filters are read once the form is closed, from the page it was over: a form
 * reloaded in the browser does not know that page before.
 */
export function useHiddenExpenseToast(view: MaybeRefOrGetter<LocalGroupView>): CloseSavedForm {
  const { t } = useI18n();
  const page = useRoute();
  const router = useRouter();
  const layout = useLayout();
  const expenseFilter = useExpenseFilter(view, useToday());
  const { showToast } = useToasts();

  /** The page on the screen without its filters when it lists the expenses, so that what is typed beside them stays. */
  function everyExpenseOf(groupId: string): RouteLocationRaw {
    const current = router.currentRoute.value;

    return current.params["groupId"] === groupId && listsExpenses(current, layout.value)
      ? { query: withoutFilters(current.query), hash: current.hash }
      : groupSectionLocation(groupId, "expenses", withoutFilters(keptListQuery(page.query)));
  }

  return async function closeSavedForm(expense, close): Promise<void> {
    await afterClosing(router, close);

    const group = toValue(view);
    const filters = knownFilters(readExpenseListState(page.query).filters, group);

    if (!listsExpenses(page, layout.value) || expenseFilter.value.filter([expense], filters).length > 0) {
      return;
    }

    showToast({
      type: "info",
      id: HIDDEN_EXPENSE_TOAST_ID,
      title: t("toasts.expenseHidden.title"),
      action: {
        label: t("toasts.expenseHidden.showAll"),
        run: () => void pageLoaded(router.push(everyExpenseOf(group.group.id))),
      },
    });
  };
}

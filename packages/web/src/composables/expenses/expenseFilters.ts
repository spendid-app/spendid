import type { Expense } from "@spendid/client";
import { computed, toValue, type ComputedRef, type MaybeRefOrGetter, type WritableComputedRef } from "vue";
import { useI18n } from "vue-i18n";
import {
  createExpenseFilter,
  knownFilters,
  type ExpenseFilter,
  type ExpenseFilters,
} from "../../domain/expenses/expenseFilters";
import { EXPENSE_LIST_PARAMETERS, expenseListQueryOf, readExpenseListState } from "../../domain/expenses/expenseQuery";
import type { ExpenseSort } from "../../domain/expenses/expenseSort";
import { listsExpenses } from "../../router/groupScreen";
import type { LocalGroupView } from "../../sync/projection";
import { useAddressState } from "../shell/addressState";
import { useLayout } from "../shell/layout";

/** The filters and the order of the expenses of a group, and what the filters leave. */
interface FilteredExpenses {
  /** The filters in force, without what the group does not have. */
  filters: WritableComputedRef<ExpenseFilters>;
  /** The order that the user chose, `undefined` for the default one. */
  sort: WritableComputedRef<ExpenseSort | undefined>;
  /** The expenses that match every filter, in the default order. */
  found: ComputedRef<Expense[]>;
  expenseFilter: ComputedRef<ExpenseFilter>;
}

/**
 * Makes the filter of the expenses of a group, made again when the group or the language changes.
 *
 * The current calendar date, `today`, is read each time it filters or counts: a new day does not make the filter again,
 * nor the folded texts it keeps.
 */
export function useExpenseFilter(
  view: MaybeRefOrGetter<LocalGroupView>,
  today: MaybeRefOrGetter<string>,
): ComputedRef<ExpenseFilter> {
  const { t, locale } = useI18n();

  return computed(() => {
    const { participants, categories } = toValue(view);

    return createExpenseFilter({
      participants,
      categories,
      locale: locale.value,
      reimbursementLabel: t("expense.reimbursement"),
      today: () => toValue(today),
    });
  });
}

/** Filters the expenses of a group, and keeps the filters and the order in the address of every page that lists them. */
export function useFilteredExpenses(
  view: MaybeRefOrGetter<LocalGroupView>,
  today: MaybeRefOrGetter<string>,
): FilteredExpenses {
  const layout = useLayout();
  const expenseFilter = useExpenseFilter(view, today);
  const state = useAddressState(
    { parameters: EXPENSE_LIST_PARAMETERS, read: readExpenseListState, write: expenseListQueryOf },
    (route) => listsExpenses(route, layout.value) && route.params["groupId"] === toValue(view).group.id,
  );
  const filters = computed({
    get: () => knownFilters(state.value.filters, toValue(view)),
    set: (next) => {
      state.value = { ...state.value, filters: next };
    },
  });
  const sort = computed({
    get: () => state.value.sort,
    set: (next) => {
      state.value = { ...state.value, sort: next };
    },
  });

  return {
    filters,
    sort,
    found: computed(() => expenseFilter.value.filter(toValue(view).expenses, filters.value)),
    expenseFilter,
  };
}

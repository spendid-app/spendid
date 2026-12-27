import type { Expense } from "@spendid/client";
import { computed, toValue, type ComputedRef, type MaybeRefOrGetter, type WritableComputedRef } from "vue";
import { useI18n } from "vue-i18n";
import {
  createExpenseFilter,
  knownFilters,
  type ExpenseFilter,
  type ExpenseFilters,
} from "../../domain/expenses/expenseFilters";
import { EXPENSE_FILTER_PARAMETERS, expenseQueryOf, readExpenseFilters } from "../../domain/expenses/expenseQuery";
import { calendarDateOf } from "../../lib/dates";
import { listsExpenses } from "../../router/groupScreen";
import type { LocalGroupView } from "../../sync/projection";
import { useAddressState } from "../shell/addressState";
import { useLayout } from "../shell/layout";

/** The filters of the expenses of a group, and what they leave. */
interface FilteredExpenses {
  /** The filters in force, without what the group does not have. */
  filters: WritableComputedRef<ExpenseFilters>;
  /** The expenses that match every filter. */
  found: ComputedRef<Expense[]>;
  expenseFilter: ComputedRef<ExpenseFilter>;
}

/** Makes the filter of the expenses of a group, made again when the group or the language changes. */
export function useExpenseFilter(view: MaybeRefOrGetter<LocalGroupView>): ComputedRef<ExpenseFilter> {
  const { t, locale } = useI18n();

  return computed(() => {
    const { participants, categories } = toValue(view);

    return createExpenseFilter({
      participants,
      categories,
      locale: locale.value,
      reimbursementLabel: t("expense.reimbursement"),
      today: () => calendarDateOf(new Date()),
    });
  });
}

/** Filters the expenses of a group, and keeps the filters in the address of every page that lists them. */
export function useFilteredExpenses(view: MaybeRefOrGetter<LocalGroupView>): FilteredExpenses {
  const layout = useLayout();
  const expenseFilter = useExpenseFilter(view);
  const state = useAddressState(
    { parameters: EXPENSE_FILTER_PARAMETERS, read: readExpenseFilters, write: expenseQueryOf },
    (route) => listsExpenses(route, layout.value) && route.params["groupId"] === toValue(view).group.id,
  );
  const filters = computed({
    get: () => knownFilters(state.value, toValue(view)),
    set: (next) => {
      state.value = next;
    },
  });

  return {
    filters,
    found: computed(() => expenseFilter.value.filter(toValue(view).expenses, filters.value)),
    expenseFilter,
  };
}

<script setup lang="ts">
  import { computed, shallowRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useFilteredExpenses } from "../../composables/expenses/expenseFilters";
  import { useLayout } from "../../composables/shell/layout";
  import { useScrollArea } from "../../composables/shell/scrollArea";
  import { useToday } from "../../composables/shell/today";
  import { EXPENSE_FILTER_BAR_HEIGHT } from "../../config/expenses";
  import { appIcons } from "../../config/icons";
  import { expenseFilterCount, isFilteringExpenses, NO_EXPENSE_FILTERS } from "../../domain/expenses/expenseFilters";
  import { rowsByPeriod, rowsWithoutPeriods } from "../../domain/expenses/expenseList";
  import { createPeriodFinder } from "../../domain/expenses/expensePeriods";
  import { expenseListQueryOf } from "../../domain/expenses/expenseQuery";
  import { DEFAULT_EXPENSE_SORT, sortExpenses } from "../../domain/expenses/expenseSort";
  import type { LocalGroupView } from "../../sync/projection";
  import FilterBar from "../filters/FilterBar.vue";
  import FilterPanel from "../filters/FilterPanel.vue";
  import AppEmpty from "../states/AppEmpty.vue";
  import ExpenseCards from "./ExpenseCards.vue";
  import ExpenseFilterChips from "./ExpenseFilterChips.vue";
  import ExpenseFilterPanel from "./ExpenseFilterPanel.vue";
  import ExpenseTable from "./ExpenseTable.vue";
  import NoExpenseMatch from "./NoExpenseMatch.vue";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t, locale } = useI18n();
  const layout = useLayout();
  /** The day that both the periods and their headings are counted from. */
  const today = useToday();
  const { filters, sort, found, expenseFilter } = useFilteredExpenses(() => view);
  const filtersOpen = shallowRef(false);

  /** The order in force: that of the table, whose headers the cards of a phone do not have to change it. */
  const order = computed(() => (layout.value === "phone" ? undefined : sort.value) ?? DEFAULT_EXPENSE_SORT);

  /** The periods add up only the expenses shown under them. An order that mixes the dates has no heading. */
  const rows = computed(() => {
    const { participants, categories } = view;
    const sorted = sortExpenses(found.value, order.value, { participants, categories, locale: locale.value });

    return order.value.id === "date"
      ? rowsByPeriod(sorted, createPeriodFinder(today.value, locale.value))
      : rowsWithoutPeriods(sorted);
  });

  /* The bar stays in sight down the list, whose rows are then others: they show from the first one. */
  const { area } = useScrollArea();
  watch(
    () => JSON.stringify(expenseListQueryOf({ filters: filters.value, sort: sort.value })),
    () => {
      if (area.value !== null) {
        area.value.scrollTop = 0;
      }
    },
  );

  const BAR_STYLE = { height: `${EXPENSE_FILTER_BAR_HEIGHT}px` };
</script>

<template>
  <AppEmpty
    v-if="view.expenses.length === 0"
    :icon="appIcons.expenses"
    :title="t('expenses.emptyTitle')"
    :description="t('expenses.emptyDescription')"
  />
  <template v-else>
    <div class="sticky top-0 z-15 flex shrink-0 flex-col justify-center bg-default px-4 sm:px-6" :style="BAR_STYLE">
      <FilterBar
        :search="filters.search"
        :search-label="t('expenses.search')"
        :search-placeholder="t('expenses.searchPlaceholder')"
        :active-count="expenseFilterCount(filters)"
        :announcement="found.length === 0 ? t('expenses.noMatch') : ''"
        :layout="layout"
        @update:search="filters = { ...filters, search: $event }"
        @open-filters="filtersOpen = true"
      />
    </div>
    <ExpenseFilterChips v-model="filters" :view="view" class="px-4 pt-1 pb-2 sm:px-6" />
    <NoExpenseMatch v-if="rows.length === 0" v-model="filters" :view="view" :expense-filter="expenseFilter" />
    <ExpenseCards v-else-if="layout === 'phone'" :view="view" :rows="rows" :today="today" />
    <ExpenseTable v-else v-model:sort="sort" :view="view" :rows="rows" :today="today" />
    <FilterPanel
      v-model:open="filtersOpen"
      :filtering="isFilteringExpenses(filters)"
      :show-label="t('expenses.filters.show', found.length)"
      :show-icon="appIcons.expenses"
      :layout="layout"
      @reset="filters = { ...NO_EXPENSE_FILTERS }"
    >
      <ExpenseFilterPanel v-model="filters" :view="view" :expense-filter="expenseFilter" />
    </FilterPanel>
  </template>
</template>

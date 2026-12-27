<script setup lang="ts">
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useExpenseFilterTexts } from "../../composables/expenses/expenseFilterTexts";
  import {
    hasPeriod,
    NO_EXPENSE_FILTERS,
    type ExpenseFilter,
    type ExpenseFilters,
  } from "../../domain/expenses/expenseFilters";
  import type { ActiveFilter, FilterSuggestion } from "../../domain/filters/filters";
  import type { LocalGroupView } from "../../sync/projection";
  import NoFilterMatch from "../filters/NoFilterMatch.vue";

  interface NoExpenseMatchProps {
    view: LocalGroupView;
    /** Tells how many expenses each suggestion would show. */
    expenseFilter: ExpenseFilter;
  }

  const { view, expenseFilter } = defineProps<NoExpenseMatchProps>();
  const filters = defineModel<ExpenseFilters>({ required: true });

  const { t } = useI18n();
  const { categoryText, participantText, periodText } = useExpenseFilterTexts(() => view);

  function droppable(current: ExpenseFilters): ActiveFilter<ExpenseFilters>[] {
    const { search, categories, participants, period } = NO_EXPENSE_FILTERS;
    const found: ActiveFilter<ExpenseFilters>[] = [];

    if (current.search.trim() !== "") {
      found.push({
        key: "search",
        label: t("filters.quoted", { text: current.search.trim() }),
        without: { ...current, search },
      });
    }

    if (current.categories.length > 0) {
      found.push({
        key: "categories",
        label: current.categories.map((key) => categoryText(key).label).join(", "),
        without: { ...current, categories },
      });
    }

    if (current.participants.length > 0) {
      found.push({
        key: "participants",
        label: current.participants.map((id) => participantText(id).label).join(", "),
        without: { ...current, participants },
      });
    }

    if (hasPeriod(current)) {
      found.push({ key: "period", label: periodText(current), without: { ...current, period } });
    }

    return found;
  }

  /** Only the filters whose removal brings expenses back. */
  const suggestions = computed<FilterSuggestion<ExpenseFilters>[]>(() =>
    droppable(filters.value).flatMap((filter) => {
      const count = expenseFilter.filter(view.expenses, filter.without).length;

      return count === 0 ? [] : [{ ...filter, found: t("expenses.count", count) }];
    }),
  );
</script>

<template>
  <NoFilterMatch
    :title="t('expenses.noMatch')"
    :suggestions="suggestions"
    class="px-4"
    @change="filters = $event"
    @reset="filters = { ...NO_EXPENSE_FILTERS }"
  />
</template>

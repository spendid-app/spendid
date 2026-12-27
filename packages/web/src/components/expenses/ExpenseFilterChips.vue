<script setup lang="ts">
  import { computed } from "vue";
  import { useExpenseFilterTexts } from "../../composables/expenses/expenseFilterTexts";
  import { hasPeriod, NO_EXPENSE_FILTERS, type ExpenseFilters } from "../../domain/expenses/expenseFilters";
  import type { ActiveFilter } from "../../domain/filters/filters";
  import type { LocalGroupView } from "../../sync/projection";
  import FilterChips from "../filters/FilterChips.vue";

  const { view } = defineProps<{ view: LocalGroupView }>();
  const filters = defineModel<ExpenseFilters>({ required: true });

  const { categoryText, participantText, periodText } = useExpenseFilterTexts(() => view);

  const chips = computed<ActiveFilter<ExpenseFilters>[]>(() => {
    const current = filters.value;
    const { categories, participants } = current;
    const found: ActiveFilter<ExpenseFilters>[] = [
      ...categories.map((key) => {
        const { label, emoji } = categoryText(key);

        return { key, label, emoji, without: { ...current, categories: categories.filter((other) => other !== key) } };
      }),
      ...participants.map((id) => {
        const { label, me } = participantText(id);

        return {
          key: id,
          label,
          me,
          without: { ...current, participants: participants.filter((other) => other !== id) },
        };
      }),
    ];

    if (hasPeriod(current)) {
      found.push({
        key: "period",
        label: periodText(current),
        without: { ...current, period: NO_EXPENSE_FILTERS.period },
      });
    }

    return found;
  });

  function clear(): void {
    filters.value = { ...NO_EXPENSE_FILTERS, search: filters.value.search };
  }
</script>

<template>
  <FilterChips :chips="chips" @change="filters = $event" @clear="clear" />
</template>

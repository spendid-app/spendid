<script setup lang="ts">
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useExpenseFilterTexts } from "../../composables/expenses/expenseFilterTexts";
  import { appIcons } from "../../config/icons";
  import {
    categoryKeyOf,
    NO_CATEGORY,
    participantsOf,
    PERIODS,
    REIMBURSEMENTS,
    type ExpenseFilter,
    type ExpenseFilters,
    type Period,
  } from "../../domain/expenses/expenseFilters";
  import type { FilterOption } from "../../domain/filters/filters";
  import type { LocalGroupView } from "../../sync/projection";
  import FilterCheckboxes from "../filters/FilterCheckboxes.vue";
  import FilterRadios from "../filters/FilterRadios.vue";
  import DateInput from "./DateInput.vue";

  interface ExpenseFilterPanelProps {
    view: LocalGroupView;
    /** Counts the expenses of each option. */
    expenseFilter: ExpenseFilter;
  }

  /** An option of the filter of the period. */
  type PeriodOption = FilterOption & { value: Period };

  const { view, expenseFilter } = defineProps<ExpenseFilterPanelProps>();
  const filters = defineModel<ExpenseFilters>({ required: true });

  const { t } = useI18n();
  const { categoryText, participantText } = useExpenseFilterTexts(() => view);

  const counts = computed(() => expenseFilter.count(view.expenses, filters.value));

  /** The categories and the participants that the expenses name, whatever the filters: an option at zero stays. */
  const usedCategories = computed(() => new Set(view.expenses.map(categoryKeyOf)));
  const namedParticipants = computed(() => new Set(view.expenses.flatMap((expense) => [...participantsOf(expense)])));

  const categoryOptions = computed<FilterOption[]>(() =>
    [...view.categories.map(({ id }) => id), NO_CATEGORY, REIMBURSEMENTS]
      .filter((key) => usedCategories.value.has(key))
      .map((key) => {
        const { label, emoji } = categoryText(key);

        return { value: key, label, emoji, count: counts.value.categories.get(key) ?? 0 };
      }),
  );

  const participantOptions = computed<FilterOption[]>(() =>
    view.participants
      .filter(({ id }) => namedParticipants.value.has(id))
      .map(({ id }) => {
        const { label, me } = participantText(id);

        return { value: id, label, me, count: counts.value.participants.get(id) ?? 0 };
      }),
  );

  /** The custom period has no number: it keeps every expense until a date is chosen. */
  const periodOptions = computed<PeriodOption[]>(() =>
    PERIODS.map((period) => ({
      value: period,
      label: t(`expenses.filters.periods.${period}`),
      count: period === "custom" ? undefined : (counts.value.periods.get(period) ?? 0),
    })),
  );

  /** A filter that has nothing to tell apart is not offered. */
  const showsCategory = computed(() => categoryOptions.value.length > 1);
  const showsParticipant = computed(() => participantOptions.value.length > 1);

  function update(change: Partial<ExpenseFilters>): void {
    filters.value = { ...filters.value, ...change };
  }
</script>

<template>
  <FilterCheckboxes
    v-if="showsCategory"
    :model-value="filters.categories"
    :title="t('expenses.filters.category')"
    :icon="appIcons.filterCategory"
    :options="categoryOptions"
    @update:model-value="update({ categories: $event })"
  />
  <FilterCheckboxes
    v-if="showsParticipant"
    :model-value="filters.participants"
    :title="t('expenses.filters.participant')"
    :icon="appIcons.participants"
    :options="participantOptions"
    @update:model-value="update({ participants: $event })"
  />
  <div class="flex flex-col gap-3">
    <FilterRadios
      :model-value="filters.period"
      :title="t('expenses.filters.period')"
      :icon="appIcons.filterPeriod"
      :options="periodOptions"
      @update:model-value="update({ period: $event })"
    />
    <div v-if="filters.period === 'custom'" class="grid gap-4 ps-6 min-[25rem]:grid-cols-2" data-test="custom-period">
      <UFormField :label="t('expenses.filters.since')">
        <DateInput
          :model-value="filters.since"
          :label="t('expenses.filters.since')"
          class="w-full"
          data-test="since"
          @update:model-value="update({ since: $event })"
        />
      </UFormField>
      <UFormField :label="t('expenses.filters.until')">
        <DateInput
          :model-value="filters.until"
          :label="t('expenses.filters.until')"
          class="w-full"
          data-test="until"
          @update:model-value="update({ until: $event })"
        />
      </UFormField>
    </div>
  </div>
</template>

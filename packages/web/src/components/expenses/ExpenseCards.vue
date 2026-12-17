<script setup lang="ts">
  import { useTemplateRef } from "vue";
  import { Translation, useI18n } from "vue-i18n";
  import { RouterLink } from "vue-router";
  import { useExpenseRows } from "../../composables/expenseRows";
  import { useGroupTexts } from "../../composables/groupTexts";
  import { EXPENSE_ROW_HEIGHTS } from "../../config/expenses";
  import type { ExpenseListRow } from "../../expenseList";
  import { expenseLocation } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import ParticipantNames from "../ParticipantNames.vue";

  interface ExpenseCardsProps {
    view: LocalGroupView;
    rows: readonly ExpenseListRow[];
  }

  const { view, rows } = defineProps<ExpenseCardsProps>();

  const { t } = useI18n();
  const { payersOf, categoryOf, kindOf, amountText } = useGroupTexts(() => view);
  const list = useTemplateRef("list");
  const { drawn, heightBefore, heightAfter, measure, dayText, replaces } = useExpenseRows({
    list,
    rows: () => rows,
    heights: EXPENSE_ROW_HEIGHTS.cards,
  });
</script>

<template>
  <div ref="list" :style="{ paddingTop: `${heightBefore}px`, paddingBottom: `${heightAfter}px` }">
    <ul :aria-label="t('group.sectionNames.expenses')">
      <li
        v-for="{ index, key, row } in drawn"
        :key="key"
        :ref="measure"
        :data-index="index"
        :aria-posinset="index + 1"
        :aria-setsize="rows.length"
        :data-test="row.kind"
      >
        <h2 v-if="row.kind === 'day'" class="flex justify-between gap-4 px-4 pt-3 pb-1 text-xs font-medium text-dimmed">
          <span class="truncate">{{ dayText(row.date) }}</span>
          <span v-if="row.spentMinor !== '0'" class="tabular-nums" data-test="day-spent">{{
            amountText(row.spentMinor)
          }}</span>
        </h2>
        <RouterLink
          v-else
          :to="expenseLocation(view.group.id, row.expense.id)"
          :replace="replaces"
          class="flex flex-col gap-0.5 border-b border-default px-4 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
        >
          <span class="flex items-baseline justify-between gap-3">
            <span class="min-w-0 truncate font-semibold text-highlighted">{{ row.expense.title }}</span>
            <span class="whitespace-nowrap tabular-nums">{{ amountText(row.expense.amountMinor) }}</span>
          </span>
          <Translation
            keypath="expenses.payersAndCategory"
            tag="span"
            class="truncate text-sm text-muted"
            data-test="row-payers"
          >
            <template #payers><ParticipantNames :parts="payersOf(row.expense)" /></template>
            <template #category>
              <span v-if="categoryOf(row.expense)" aria-hidden="true">{{ categoryOf(row.expense)?.icon }} </span>
              {{ kindOf(row.expense) }}
            </template>
          </Translation>
        </RouterLink>
      </li>
    </ul>
  </div>
</template>

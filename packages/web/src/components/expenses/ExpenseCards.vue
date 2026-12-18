<script setup lang="ts">
  import { useTemplateRef } from "vue";
  import { Translation, useI18n } from "vue-i18n";
  import { RouterLink } from "vue-router";
  import { useExpenseRows } from "../../composables/expenseRows";
  import { useGroupTexts } from "../../composables/groupTexts";
  import { EXPENSE_ROW_HEIGHTS } from "../../config/expenses";
  import { formatCalendarDate } from "../../dates";
  import type { ExpenseListRow } from "../../expenseList";
  import { expenseLocation } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import ParticipantNames from "../ParticipantNames.vue";
  import DayHeadingText from "./DayHeadingText.vue";

  interface ExpenseCardsProps {
    view: LocalGroupView;
    rows: readonly ExpenseListRow[];
  }

  const { view, rows } = defineProps<ExpenseCardsProps>();

  const { t, locale } = useI18n();
  const { payersOf, categoryOf, kindOf, amountText } = useGroupTexts(() => view);
  const list = useTemplateRef("list");
  const { drawn, heightBefore, heightAfter, measure, dayText, replaces, stuckDay } = useExpenseRows({
    list,
    stuckHeading: useTemplateRef("stuck"),
    stickAt: 0,
    rows: () => rows,
    heights: EXPENSE_ROW_HEIGHTS.cards,
  });
</script>

<template>
  <div ref="list" :style="{ paddingTop: `${heightBefore}px`, paddingBottom: `${heightAfter}px` }">
    <!-- The heading of the day at the top, over the rows; the heading of each day in the list says it to a screen reader. -->
    <div class="sticky top-0 z-5 h-0" aria-hidden="true">
      <p
        v-show="stuckDay !== undefined"
        ref="stuck"
        class="truncate bg-default px-4 pt-3 pb-1 text-xs font-medium text-dimmed"
        data-test="stuck-day"
      >
        <DayHeadingText
          v-if="stuckDay !== undefined"
          :day="dayText(stuckDay.date)"
          :spent="stuckDay.spentMinor === '0' ? undefined : amountText(stuckDay.spentMinor)"
        />
      </p>
    </div>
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
        <h2 v-if="row.kind === 'day'" class="truncate px-4 pt-3 pb-1 text-xs font-medium text-dimmed">
          <DayHeadingText
            :day="dayText(row.date)"
            :spent="row.spentMinor === '0' ? undefined : amountText(row.spentMinor)"
          />
        </h2>
        <RouterLink
          v-else
          :to="expenseLocation(view.group.id, row.expense.id)"
          :replace="replaces"
          class="relative flex flex-col gap-0.5 border-b border-transparent px-4 after:pointer-events-none after:absolute after:inset-x-4 after:bottom-0 after:h-px after:bg-(--ui-border)/60 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
        >
          <span class="flex items-baseline justify-between gap-3">
            <span class="min-w-0 truncate font-semibold text-highlighted">{{ row.expense.title }}</span>
            <span class="whitespace-nowrap tabular-nums">{{ amountText(row.expense.amountMinor) }}</span>
          </span>
          <span class="flex items-baseline justify-between gap-3 text-sm text-muted">
            <Translation
              keypath="expenses.payersAndCategory"
              tag="span"
              class="min-w-0 truncate"
              data-test="row-payers"
            >
              <template #payers><ParticipantNames :parts="payersOf(row.expense)" /></template>
              <template #category>
                <span v-if="categoryOf(row.expense)" aria-hidden="true">{{ categoryOf(row.expense)?.icon }} </span>
                {{ kindOf(row.expense) }}
              </template>
            </Translation>
            <span class="whitespace-nowrap" data-test="row-date">{{
              formatCalendarDate(row.expense.date, locale)
            }}</span>
          </span>
        </RouterLink>
      </li>
    </ul>
  </div>
</template>

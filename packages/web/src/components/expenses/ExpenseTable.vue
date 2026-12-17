<script setup lang="ts">
  import { useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterLink } from "vue-router";
  import { useExpenseRows } from "../../composables/expenseRows";
  import { useGroupTexts } from "../../composables/groupTexts";
  import { EXPENSE_ROW_HEIGHTS } from "../../config/expenses";
  import { formatCalendarDate } from "../../dates";
  import type { ExpenseListRow } from "../../expenseList";
  import { expenseLocation } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import ParticipantNames from "../ParticipantNames.vue";

  interface ExpenseTableProps {
    view: LocalGroupView;
    rows: readonly ExpenseListRow[];
  }

  const { view, rows } = defineProps<ExpenseTableProps>();

  const { t, locale } = useI18n();
  const { payersOf, beneficiariesOf, splitOf, categoryOf, kindOf, amountText } = useGroupTexts(() => view);
  const list = useTemplateRef("list");
  const { drawn, heightBefore, heightAfter, measure, dayText, isOpen, replaces } = useExpenseRows({
    list,
    rows: () => rows,
    heights: EXPENSE_ROW_HEIGHTS.table,
  });

  const COLUMN_COUNT = 7;
  const CELL = "truncate border-b border-default px-3 py-2.5 first:ps-4 last:pe-4 sm:first:ps-6 sm:last:pe-6";
  const HEADER_CELL = `${CELL} font-semibold text-muted`;
  /**
   * A column that a narrow list leaves out, the day headings already giving the date.
   *
   * It keeps its cells at no width rather than none: the day headings span every column, which would otherwise make
   * up the missing ones.
   */
  const WIDE_ONLY = "@max-4xl:w-0 @max-4xl:px-0";
  const WIDE_ONLY_CONTENT = "@max-4xl:hidden";
</script>

<template>
  <!-- Fixed columns, sized by the header: the widths would otherwise change with the rows that the scroll draws. -->
  <div class="@container w-full">
    <table
      class="w-full table-fixed border-separate border-spacing-0 text-sm"
      :aria-label="t('group.sectionNames.expenses')"
      :aria-rowcount="rows.length + 1"
    >
      <thead class="sticky top-0 z-10 bg-default">
        <tr aria-rowindex="1">
          <th scope="col" class="text-start" :class="HEADER_CELL">{{ t("expenses.columns.title") }}</th>
          <th scope="col" class="w-30 text-start" :class="[HEADER_CELL, WIDE_ONLY]">
            <span :class="WIDE_ONLY_CONTENT">{{ t("expenses.columns.date") }}</span>
          </th>
          <th scope="col" class="w-36 text-start" :class="HEADER_CELL">{{ t("expenses.columns.category") }}</th>
          <th scope="col" class="w-[15%] text-start" :class="HEADER_CELL">{{ t("expenses.columns.paidBy") }}</th>
          <th scope="col" class="w-[15%] text-start" :class="HEADER_CELL">{{ t("expenses.columns.for") }}</th>
          <th scope="col" class="w-32 text-start" :class="[HEADER_CELL, WIDE_ONLY]">
            <span :class="WIDE_ONLY_CONTENT">{{ t("expenses.columns.split") }}</span>
          </th>
          <th scope="col" class="w-32 text-end" :class="HEADER_CELL">{{ t("expenses.columns.amount") }}</th>
        </tr>
      </thead>
      <tbody ref="list">
        <tr v-if="heightBefore > 0" aria-hidden="true">
          <td :colspan="COLUMN_COUNT" class="p-0" :style="{ height: `${heightBefore}px` }" />
        </tr>
        <template v-for="{ index, key, row } in drawn" :key="key">
          <tr v-if="row.kind === 'day'" :ref="measure" :data-index="index" :aria-rowindex="index + 2" data-test="day">
            <th
              :colspan="COLUMN_COUNT"
              scope="colgroup"
              class="border-b border-default bg-elevated/50 px-4 py-2 text-start font-medium text-muted sm:px-6"
            >
              {{ dayText(row.date) }}
            </th>
          </tr>
          <tr
            v-else
            :ref="measure"
            :data-index="index"
            :aria-rowindex="index + 2"
            class="relative"
            :class="isOpen(row.expense.id) ? 'bg-primary/10' : 'hover:bg-elevated/50'"
            data-test="expense"
          >
            <td :class="CELL">
              <RouterLink
                :to="expenseLocation(view.group.id, row.expense.id)"
                :replace="replaces"
                :title="row.expense.title"
                class="font-semibold text-highlighted outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary"
              >
                {{ row.expense.title }}
              </RouterLink>
            </td>
            <td class="text-muted" :class="[CELL, WIDE_ONLY]">
              <span :class="WIDE_ONLY_CONTENT">{{ formatCalendarDate(row.expense.date, locale) }}</span>
            </td>
            <td class="text-muted" :class="CELL">
              <span v-if="categoryOf(row.expense)" aria-hidden="true">{{ categoryOf(row.expense)?.icon }}</span>
              {{ kindOf(row.expense) }}
            </td>
            <td class="text-muted" :class="CELL" data-test="row-payers">
              <ParticipantNames :parts="payersOf(row.expense)" />
            </td>
            <td class="text-muted" :class="CELL" data-test="row-beneficiaries">
              <ParticipantNames :parts="beneficiariesOf(row.expense)" />
            </td>
            <td class="text-muted" :class="[CELL, WIDE_ONLY]">
              <span :class="WIDE_ONLY_CONTENT">{{ splitOf(row.expense) }}</span>
            </td>
            <td class="text-end tabular-nums" :class="CELL">{{ amountText(row.expense.amountMinor) }}</td>
          </tr>
        </template>
        <tr v-if="heightAfter > 0" aria-hidden="true">
          <td :colspan="COLUMN_COUNT" class="p-0" :style="{ height: `${heightAfter}px` }" />
        </tr>
      </tbody>
    </table>
  </div>
</template>

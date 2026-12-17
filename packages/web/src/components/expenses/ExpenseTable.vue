<script setup lang="ts">
  import { useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterLink } from "vue-router";
  import { useExpenseRows } from "../../composables/expenseRows";
  import { useGroupTexts } from "../../composables/groupTexts";
  import { EXPENSE_ROW_HEIGHTS } from "../../config/expenses";
  import type { ExpenseListRow } from "../../expenseList";
  import { expenseLocation } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";

  interface ExpenseTableProps {
    view: LocalGroupView;
    rows: readonly ExpenseListRow[];
  }

  const { view, rows } = defineProps<ExpenseTableProps>();

  const { t } = useI18n();
  const { payersOf, categoryOf, kindOf, amountText } = useGroupTexts(() => view);
  const list = useTemplateRef("list");
  const { drawn, heightBefore, heightAfter, measure, dayText, isOpen, replaces } = useExpenseRows({
    list,
    rows: () => rows,
    heights: EXPENSE_ROW_HEIGHTS.table,
  });

  const COLUMN_COUNT = 4;
  const CELL = "truncate border-b border-default px-3 py-2.5 first:ps-4 last:pe-4 sm:first:ps-6 sm:last:pe-6";
  const HEADER_CELL = `${CELL} font-semibold text-muted`;
</script>

<template>
  <!-- Fixed columns: the widths would otherwise change with the rows that the scroll draws. -->
  <table
    class="w-full table-fixed border-separate border-spacing-0 text-sm"
    :aria-label="t('group.sectionNames.expenses')"
    :aria-rowcount="rows.length + 1"
  >
    <colgroup>
      <col />
      <col class="w-1/5" />
      <col class="w-1/5" />
      <col class="w-40" />
    </colgroup>
    <thead class="sticky top-0 z-10 bg-default">
      <tr aria-rowindex="1">
        <th scope="col" class="text-start" :class="HEADER_CELL">{{ t("expenses.columns.title") }}</th>
        <th scope="col" class="text-start" :class="HEADER_CELL">{{ t("expenses.columns.category") }}</th>
        <th scope="col" class="text-start" :class="HEADER_CELL">{{ t("expenses.columns.paidBy") }}</th>
        <th scope="col" class="text-end" :class="HEADER_CELL">{{ t("expenses.columns.amount") }}</th>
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
          <td class="text-muted" :class="CELL">
            <span v-if="categoryOf(row.expense)" aria-hidden="true">{{ categoryOf(row.expense)?.icon }}</span>
            {{ kindOf(row.expense) }}
          </td>
          <td class="text-muted" :class="CELL">{{ payersOf(row.expense) }}</td>
          <td class="text-end tabular-nums" :class="CELL">{{ amountText(row.expense.amountMinor) }}</td>
        </tr>
      </template>
      <tr v-if="heightAfter > 0" aria-hidden="true">
        <td :colspan="COLUMN_COUNT" class="p-0" :style="{ height: `${heightAfter}px` }" />
      </tr>
    </tbody>
  </table>
</template>

<script setup lang="ts">
  import type { ContextMenuItem } from "@nuxt/ui";
  import UContextMenu from "@nuxt/ui/components/ContextMenu.vue";
  import type { Expense } from "@spendid/client";
  import { shallowRef, useTemplateRef } from "vue";
  import { Translation, useI18n } from "vue-i18n";
  import { RouterLink } from "vue-router";
  import { useExpenseActions } from "../../composables/expenses/expenseActions";
  import { useExpenseWrites } from "../../composables/expenses/expenseWrites";
  import { useExpenseRows } from "../../composables/expenses/expenseRows";
  import { useGroupTexts } from "../../composables/groups/groupTexts";
  import { useLongPressMenu } from "../../composables/shell/longPressMenu";
  import {
    EXPENSE_FILTER_BAR_HEIGHT,
    EXPENSE_ROW_HEIGHTS,
    FOCUSED_CARD_ROOM_BELOW,
    FOCUSED_ROW_GAP,
  } from "../../config/expenses";
  import { formatCalendarDate } from "../../lib/dates";
  import type { ExpenseListRow } from "../../domain/expenses/expenseList";
  import { expenseLocation } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import ParticipantNames from "../ParticipantNames.vue";
  import PeriodHeadingText from "./PeriodHeadingText.vue";
  import ExpenseDeleteModal from "./ExpenseDeleteModal.vue";

  interface ExpenseCardsProps {
    view: LocalGroupView;
    rows: readonly ExpenseListRow[];
    /** The current calendar date, from which the periods of the rows are counted. */
    today: string;
  }

  const { view, rows, today } = defineProps<ExpenseCardsProps>();

  const { t, locale } = useI18n();
  const { payersOf, categoryOf, kindOf, amountText } = useGroupTexts(() => view);
  const list = useTemplateRef("list");
  const { drawn, heightBefore, heightAfter, measure, periodText, stuckPeriod, focus } = useExpenseRows({
    root: list,
    list,
    stuckHeading: useTemplateRef("stuck"),
    stickAt: EXPENSE_FILTER_BAR_HEIGHT,
    rows: () => rows,
    today: () => today,
    heights: EXPENSE_ROW_HEIGHTS.cards,
    roomBelow: FOCUSED_CARD_ROOM_BELOW,
  });

  /** The group the list was opened in, which a deletion under way still writes into once the list is left. */
  const { remove: removeExpense } = useExpenseWrites(view.group.id);
  /** The expense whose deletion waits for a confirmation. */
  const deleting = shallowRef<Expense>();
  const { menuOf } = useExpenseActions({
    groupId: view.group.id,
    askToDelete: (expense) => {
      deleting.value = expense;
    },
    focusedExpense: focus.focusedExpense,
  });

  /** Items of the menu that a right click or a long press opens, for the card it was made on. */
  const contextItems = shallowRef<ContextMenuItem[][]>([]);
  const { onPress, onKey, onMenuToggle, onRowClick } = useLongPressMenu();

  /**
   * Gives the menu the items of the expense under the event.
   *
   * Elsewhere, such as on a heading, the menu stays closed.
   */
  function prepareMenu(event: Event): void {
    const card = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-test="expense"]') : null;
    const target = rows[Number(card?.dataset["index"])];

    if (target?.kind !== "expense") {
      event.stopPropagation();

      return;
    }

    contextItems.value = menuOf(target.expense);
  }

  /** A long press fires no `contextmenu` on every browser, so the items are also set from the press itself. */
  function onPointerdown(event: PointerEvent): void {
    onPress(event);

    if (event.pointerType !== "mouse") {
      prepareMenu(event);
    }
  }

  /** The heading of the period at the top stays under the bar of the filters. */
  const STUCK_STYLE = { top: `${EXPENSE_FILTER_BAR_HEIGHT}px` };

  /** How far from the top the focus brings a card, clear of the bar and the heading of the period. */
  const FOCUS_TOP = `${EXPENSE_FILTER_BAR_HEIGHT + EXPENSE_ROW_HEIGHTS.cards.period + FOCUSED_ROW_GAP}px`;

  /** The line under a card but the last one. */
  const CARD_LINE =
    "after:pointer-events-none after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-(--ui-border)/60";

  async function confirmDeletion(expenseId: string): Promise<void> {
    focus.prepareDeletion(expenseId);
    await removeExpense(expenseId);
  }
</script>

<template>
  <UContextMenu :items="contextItems" :external-icon="false" @update:open="onMenuToggle">
    <div
      ref="list"
      tabindex="-1"
      class="outline-none"
      :style="{ '--focus-top': FOCUS_TOP, paddingTop: `${heightBefore}px`, paddingBottom: `${heightAfter}px` }"
      @contextmenu.capture="prepareMenu"
      @pointerdown.capture="onPointerdown"
      @keydown.capture="onKey"
      @click.capture="onRowClick"
    >
      <!-- The heading of the period at the top, over the rows; the heading of each period in the list says it to a screen reader. -->
      <div class="sticky z-5 h-0" :style="STUCK_STYLE" aria-hidden="true">
        <p
          v-show="stuckPeriod !== undefined"
          ref="stuck"
          data-test="stuck-period"
          class="truncate bg-default px-4 pt-3 pb-1 text-xs font-medium text-dimmed"
        >
          <PeriodHeadingText
            v-if="stuckPeriod !== undefined"
            :period="periodText(stuckPeriod)"
            :spent="stuckPeriod.spentMinor === '0' ? undefined : amountText(stuckPeriod.spentMinor)"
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
          <h2 v-if="row.kind === 'period'" class="truncate px-4 pt-3 pb-1 text-xs font-medium text-dimmed">
            <PeriodHeadingText
              :period="periodText(row)"
              :spent="row.spentMinor === '0' ? undefined : amountText(row.spentMinor)"
            />
          </h2>
          <RouterLink
            v-else
            :to="expenseLocation(view.group.id, row.expense.id)"
            class="relative mx-2 flex scroll-mt-(--focus-top) flex-col gap-0.5 rounded-lg border-b border-transparent px-2 py-2.5 select-none [-webkit-touch-callout:none] active:bg-elevated focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
            :class="index < rows.length - 1 && CARD_LINE"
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
  </UContextMenu>
  <ExpenseDeleteModal
    :expense="deleting"
    @confirm="confirmDeletion"
    @close="deleting = undefined"
    @close-auto-focus="focus.onDeletionClosed"
  />
</template>

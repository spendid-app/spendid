<script setup lang="ts">
  import type { ContextMenuItem } from "@nuxt/ui";
  import UContextMenu from "@nuxt/ui/components/ContextMenu.vue";
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import UTooltip from "@nuxt/ui/components/Tooltip.vue";
  import type { Expense } from "@spendid/client";
  import { shallowRef, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterLink } from "vue-router";
  import { useExpenseActions } from "../../composables/expenses/expenseActions";
  import { useExpenseWrites } from "../../composables/expenses/expenseWrites";
  import { useExpenseRows } from "../../composables/expenses/expenseRows";
  import { EXPENSE_COLUMNS, useExpenseTooltips } from "../../composables/expenses/expenseTooltips";
  import { useGroupTexts } from "../../composables/groups/groupTexts";
  import { useSharedTooltip, type TooltipSubject } from "../../composables/shell/sharedTooltip";
  import {
    EXPENSE_FILTER_BAR_HEIGHT,
    EXPENSE_ROW_HEIGHTS,
    EXPENSE_TABLE_HEADER_HEIGHT,
    FOCUSED_ROW_GAP,
  } from "../../config/expenses";
  import { formatCalendarDate } from "../../lib/dates";
  import { iconDrawing } from "../../lib/iconDrawings";
  import type { ExpenseListRow } from "../../domain/expenses/expenseList";
  import {
    DEFAULT_EXPENSE_SORT,
    nextExpenseSort,
    type ExpenseSort,
    type ExpenseSortColumn,
  } from "../../domain/expenses/expenseSort";
  import { appIcons } from "../../config/icons";
  import { expenseLocation } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import ParticipantNames from "../ParticipantNames.vue";
  import SortableHeader from "../SortableHeader.vue";
  import PeriodHeadingText from "./PeriodHeadingText.vue";
  import ExpenseDeleteModal from "./ExpenseDeleteModal.vue";

  interface ExpenseTableProps {
    view: LocalGroupView;
    rows: readonly ExpenseListRow[];
    /** The current calendar date, from which the periods of the rows are counted. */
    today: string;
  }

  const { view, rows, today } = defineProps<ExpenseTableProps>();
  /** The order that the user chose, `undefined` for the default one. */
  const sort = defineModel<ExpenseSort | undefined>("sort", { required: true });

  const { t, locale } = useI18n();
  const { payersOf, beneficiariesOf, splitOf, categoryOf, kindOf, amountText } = useGroupTexts(() => view);
  const list = useTemplateRef("list");
  /** Where the heading of the period stays: under the bar of the filters and the header of the table. */
  const STUCK_TOP = EXPENSE_FILTER_BAR_HEIGHT + EXPENSE_TABLE_HEADER_HEIGHT;
  const { drawn, heightBefore, heightAfter, measure, periodText, stuckPeriod, focus } = useExpenseRows({
    root: useTemplateRef("root"),
    list,
    stuckHeading: useTemplateRef("stuck"),
    stickAt: STUCK_TOP,
    rows: () => rows,
    today: () => today,
    heights: EXPENSE_ROW_HEIGHTS.table,
    roomBelow: FOCUSED_ROW_GAP,
  });

  /** The group the list was opened in, which a deletion under way still writes into once the list is left. */
  const groupId = view.group.id;
  const { remove: removeExpense } = useExpenseWrites(groupId);
  /** The expense whose deletion waits for a confirmation. */
  const deleting = shallowRef<Expense>();
  const {
    actions,
    run: runAction,
    menuOf,
  } = useExpenseActions({
    groupId,
    askToDelete: (expense) => {
      deleting.value = expense;
    },
    focusedExpense: focus.focusedExpense,
  });

  /** The icons of the buttons of the rows: an icon component in each row would make the list scroll slower. */
  const ROW_ICONS = {
    edit: iconDrawing(appIcons.editExpense),
    duplicate: iconDrawing(appIcons.duplicateExpense),
    delete: iconDrawing(appIcons.deleteExpense),
    more: iconDrawing(appIcons.more),
  } as const;

  /**
   * The menu that the button of a row opens: one for the whole list, placed by the button pressed last.
   *
   * A menu and a button component in each row would make a long list scroll several times slower.
   */
  const menuOpen = shallowRef(false);
  const menuItems = shallowRef<ContextMenuItem[][]>([]);
  const menuAnchor = shallowRef<HTMLElement>();
  /** Where the trigger of the menu sits: over the button pressed last, so that the menu opens beside it. */
  const menuPlace = shallowRef<Record<string, string>>({});
  /** The expense whose menu is open from its button. */
  const menuFor = shallowRef<string>();

  function openMenu(event: MouseEvent, expense: Expense): void {
    if (event.currentTarget instanceof HTMLElement) {
      menuAnchor.value = event.currentTarget;
      const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
      menuPlace.value = { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` };
      menuItems.value = menuOf(expense);
      menuFor.value = expense.id;
      menuOpen.value = true;
    }
  }

  function onMenuOpenChange(open: boolean): void {
    menuOpen.value = open;

    if (!open) {
      menuFor.value = undefined;
    }
  }

  /** Gives the focus back to the button that opened the menu, which is not the trigger of the menu. */
  function onMenuCloseAutoFocus(event: Event): void {
    event.preventDefault();
    menuAnchor.value?.focus();
  }

  /** Items of the menu that a right click opens, for the row that was clicked last. */
  const contextItems = shallowRef<ContextMenuItem[][]>([]);

  /**
   * Gives the menu the items of the expense under the event.
   *
   * Elsewhere, such as on a heading, the menu stays closed. A touch or a pen opens it after a long press, which fires
   * no `contextmenu` on every browser, so the items are also set from the press itself.
   */
  function prepareMenu(event: Event): void {
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-test="expense"]') : null;
    const target = rows[Number(row?.dataset["index"])];

    if (target?.kind !== "expense") {
      event.stopPropagation();

      return;
    }

    contextItems.value = menuOf(target.expense);
  }

  /** Prepares the menu at the start of a long press, which only a touch or a pen makes. */
  function onPointerdown(event: PointerEvent): void {
    if (event.pointerType === "mouse") {
      return;
    }

    prepareMenu(event);
  }

  const tooltipOf = useExpenseTooltips(() => view);

  /** The key that does the same as a button of a row, only on the row with the focus: it acts on that one. */
  function keysOfButton(button: HTMLElement): string[] | undefined {
    const row = button.closest("tr");

    return row?.contains(document.activeElement) === true
      ? actions.value.find(({ key }) => key === button.dataset["action"])?.hint?.keys
      : undefined;
  }

  /** What the pointer rests on: a button, which names itself, or a cell, which says what it cuts or leaves out. */
  function tooltipSubjectOf(target: Element, clientX: number | undefined): TooltipSubject | undefined {
    const named = target.closest<HTMLElement>("[data-tooltip]");

    if (named !== null) {
      const text = named.dataset["tooltip"];

      return text === undefined ? undefined : { anchor: named, text, keys: keysOfButton(named) };
    }

    const row = target.closest<HTMLTableRowElement>('tr[data-test="expense"]');
    const entry = rows[Number(row?.dataset["index"])];

    if (clientX === undefined || row === null || entry?.kind !== "expense") {
      return undefined;
    }

    /* The link of the row covers its cells: the one under the pointer is found by its place. */
    for (const cell of row.cells) {
      const { left, right } = cell.getBoundingClientRect();
      const column = EXPENSE_COLUMNS[cell.cellIndex];

      if (clientX >= left && clientX < right && column !== undefined) {
        const text = tooltipOf(entry.expense, column, cell);

        return text === undefined ? undefined : { anchor: cell, text };
      }
    }

    return undefined;
  }

  const { shown: tooltip, onPointerMove, onFocusIn, hide: hideTooltip } = useSharedTooltip(tooltipSubjectOf);
  /** The tooltip spreads over several lines: a list of participants, a description. */
  const TOOLTIP_UI = { content: "h-auto max-w-80 py-1.5", text: "whitespace-pre-line" };

  function onTooltipOpenChange(open: boolean): void {
    if (!open) {
      hideTooltip();
    }
  }

  async function confirmDeletion(expenseId: string): Promise<void> {
    focus.prepareDeletion(expenseId);
    await removeExpense(expenseId);
  }

  const COLUMN_COUNT = EXPENSE_COLUMNS.length;
  /**
   * The box of a cell, whose bottom border stays transparent.
   *
   * The border keeps the rows at their expected height; the first cell of a row draws the line of the row in it.
   */
  const CELL = "truncate border-b border-transparent px-3 py-2.5 first:ps-4 last:pe-4 sm:first:ps-6 sm:last:pe-6";
  const HEADER_CELL = `${CELL} font-semibold text-highlighted`;
  /** The cell of the buttons of a row, with less padding than the others: its buttons need all of its width. */
  const ACTIONS_CELL = "border-b border-transparent py-2.5 ps-0 pe-3 sm:pe-5";
  /**
   * A line across the row of a cell, which stops short of the edges.
   *
   * The first cell draws it, placed by the row: drawn by the row itself, it would add a cell to it.
   */
  const LINE = "after:pointer-events-none after:absolute after:inset-x-4 after:bottom-0 after:h-px sm:after:inset-x-6";
  /** The line under the header, which stands out from those of the rows. */
  const HEADER_LINE = `${LINE} after:bg-(--ui-border-accented)`;
  /** The line under a row but the last one, lighter than the other lines of the interface. */
  const ROW_LINE = `${LINE} after:bg-(--ui-border)/60`;
  /** A button of a row, which shows only its icon and names itself in a tooltip. */
  const ICON_BUTTON =
    "inline-flex scroll-mt-(--focus-top) rounded-md p-1 focus-visible:outline-2 focus-visible:outline-primary";
  const NEUTRAL_BUTTON =
    "text-muted hover:bg-elevated hover:text-highlighted aria-expanded:bg-elevated aria-expanded:text-highlighted";
  /** A button that destroys something, in the color of errors. */
  const DESTRUCTIVE_BUTTON = "text-error hover:bg-error/10";
  const STUCK_STYLE = { top: `${STUCK_TOP}px` };
  /**
   * How far from the top the focus brings a row, clear of the bar, the header and the heading of the period.
   *
   * On what takes the focus, not as a padding of the scroll area: the search, in the bar, would then scroll the list.
   */
  const FOCUS_STYLE = { "--focus-top": `${STUCK_TOP + EXPENSE_ROW_HEIGHTS.table.period + FOCUSED_ROW_GAP}px` };
  /** The header of the table stays under the bar of the filters. */
  const HEADER_STYLE = { top: `${EXPENSE_FILTER_BAR_HEIGHT}px` };

  /** Which way a column orders the rows, `false` when it does not. */
  function directionOf(column: ExpenseSortColumn): false | "asc" | "desc" {
    const { id, desc } = sort.value ?? DEFAULT_EXPENSE_SORT;

    if (id !== column) {
      return false;
    }

    return desc ? "desc" : "asc";
  }

  /** The order of a column, as a screen reader says it. */
  function ariaSortOf(column: ExpenseSortColumn): "ascending" | "descending" | "none" {
    const direction = directionOf(column);

    if (direction === false) {
      return "none";
    }

    return direction === "asc" ? "ascending" : "descending";
  }

  /** How a column that only a wide enough list shows hides its cells, and their content. */
  interface OptionalColumn {
    cell: string;
    content: string;
  }

  /**
   * The columns that the list shows as its width allows.
   *
   * They come in this order: the category, who the expense is for, then how it is split. A hidden column keeps its cells at no width rather than none: the headings of the periods span every column,
   * which would otherwise make up the missing ones.
   */
  const OPTIONAL_COLUMNS = {
    category: { cell: "@max-3xl:w-0 @max-3xl:px-0", content: "@max-3xl:hidden" },
    beneficiaries: { cell: "@max-4xl:w-0 @max-4xl:px-0", content: "@max-4xl:hidden" },
    split: { cell: "@max-5xl:w-0 @max-5xl:px-0", content: "@max-5xl:hidden" },
  } as const satisfies Record<string, OptionalColumn>;
</script>

<template>
  <!-- Fixed columns, sized by the header: the widths would otherwise change with the rows that the scroll draws. -->
  <UContextMenu :items="contextItems" :external-icon="false">
    <div
      ref="root"
      tabindex="-1"
      class="@container w-full outline-none"
      :style="FOCUS_STYLE"
      @contextmenu.capture="prepareMenu"
      @pointerdown.capture="onPointerdown"
      @pointermove="onPointerMove"
      @pointerleave="hideTooltip"
      @pointerdown="hideTooltip"
      @focusin="onFocusIn"
      @focusout="hideTooltip"
    >
      <!-- The heading of the period at the top, over the rows; the heading of each period in the table says it to a screen reader. -->
      <div class="sticky z-5 h-0" :style="STUCK_STYLE" aria-hidden="true">
        <p
          v-show="stuckPeriod !== undefined"
          ref="stuck"
          data-test="stuck-period"
          class="truncate bg-default px-4 pt-3 pb-1 text-xs font-medium text-dimmed sm:px-6"
        >
          <PeriodHeadingText
            v-if="stuckPeriod !== undefined"
            :period="periodText(stuckPeriod)"
            :spent="stuckPeriod.spentMinor === '0' ? undefined : amountText(stuckPeriod.spentMinor)"
          />
        </p>
      </div>
      <table
        class="w-full table-fixed border-separate border-spacing-0 text-sm"
        :aria-label="t('group.sectionNames.expenses')"
        :aria-rowcount="rows.length + 1"
      >
        <thead class="sticky z-10 bg-default" :style="HEADER_STYLE">
          <tr aria-rowindex="1">
            <th scope="col" class="text-start" :class="[HEADER_CELL, HEADER_LINE]" :aria-sort="ariaSortOf('title')">
              <SortableHeader
                class="-my-1.5 align-top"
                :label="t('expenses.columns.title')"
                sortable
                :direction="directionOf('title')"
                :aligned-to-end="false"
                @toggle="sort = nextExpenseSort(sort, 'title')"
              />
            </th>
            <th scope="col" class="w-28 text-end" :class="HEADER_CELL" :aria-sort="ariaSortOf('amount')">
              <SortableHeader
                class="-my-1.5 align-top"
                :label="t('expenses.columns.amount')"
                sortable
                :direction="directionOf('amount')"
                :aligned-to-end="true"
                @toggle="sort = nextExpenseSort(sort, 'amount')"
              />
            </th>
            <th scope="col" class="w-[15%] text-start" :class="HEADER_CELL" :aria-sort="ariaSortOf('payers')">
              <SortableHeader
                class="-my-1.5 align-top"
                :label="t('expenses.columns.paidBy')"
                sortable
                :direction="directionOf('payers')"
                :aligned-to-end="false"
                @toggle="sort = nextExpenseSort(sort, 'payers')"
              />
            </th>
            <th scope="col" class="w-[15%] text-start" :class="[HEADER_CELL, OPTIONAL_COLUMNS.beneficiaries.cell]">
              <span :class="OPTIONAL_COLUMNS.beneficiaries.content">{{ t("expenses.columns.paidFor") }}</span>
            </th>
            <th
              scope="col"
              class="w-36 text-start"
              :class="[HEADER_CELL, OPTIONAL_COLUMNS.category.cell]"
              :aria-sort="ariaSortOf('category')"
            >
              <SortableHeader
                class="-my-1.5 align-top"
                :class="OPTIONAL_COLUMNS.category.content"
                :label="t('expenses.columns.category')"
                sortable
                :direction="directionOf('category')"
                :aligned-to-end="false"
                @toggle="sort = nextExpenseSort(sort, 'category')"
              />
            </th>
            <th scope="col" class="w-32 text-start" :class="[HEADER_CELL, OPTIONAL_COLUMNS.split.cell]">
              <span :class="OPTIONAL_COLUMNS.split.content">{{ t("expenses.columns.split") }}</span>
            </th>
            <th scope="col" class="w-30 text-start" :class="HEADER_CELL" :aria-sort="ariaSortOf('date')">
              <SortableHeader
                class="-my-1.5 align-top"
                :label="t('expenses.columns.date')"
                sortable
                :direction="directionOf('date')"
                :aligned-to-end="false"
                @toggle="sort = nextExpenseSort(sort, 'date')"
              />
            </th>
            <th scope="col" class="w-12 @6xl:w-28" :class="ACTIONS_CELL">
              <span class="sr-only">{{ t("expenses.actionsColumn") }}</span>
            </th>
          </tr>
        </thead>
        <tbody ref="list">
          <tr v-if="heightBefore > 0" aria-hidden="true">
            <td :colspan="COLUMN_COUNT" class="p-0" :style="{ height: `${heightBefore}px` }" />
          </tr>
          <template v-for="{ index, key, row } in drawn" :key="key">
            <tr
              v-if="row.kind === 'period'"
              :ref="measure"
              :data-index="index"
              :aria-rowindex="index + 2"
              data-test="period"
            >
              <th
                :colspan="COLUMN_COUNT"
                scope="colgroup"
                class="truncate px-4 pt-3 pb-1 text-start text-xs font-medium text-dimmed sm:px-6"
              >
                <PeriodHeadingText
                  :period="periodText(row)"
                  :spent="row.spentMinor === '0' ? undefined : amountText(row.spentMinor)"
                />
              </th>
            </tr>
            <tr
              v-else
              :ref="measure"
              :data-index="index"
              :aria-rowindex="index + 2"
              class="group relative hover:bg-elevated/50 [&:has(a:active)>td]:bg-elevated [&:has(a:active)>td:first-child]:rounded-s-lg [&:has(a:active)>td:last-child]:rounded-e-lg"
              data-test="expense"
            >
              <td :class="[CELL, index < rows.length - 1 && ROW_LINE]">
                <RouterLink
                  :to="expenseLocation(view.group.id, row.expense.id)"
                  class="scroll-mt-(--focus-top) font-semibold text-highlighted outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary"
                >
                  {{ row.expense.title }}
                </RouterLink>
              </td>
              <td class="text-end tabular-nums" :class="CELL">{{ amountText(row.expense.amountMinor) }}</td>
              <td class="text-muted" :class="CELL" data-test="row-payers">
                <ParticipantNames :parts="payersOf(row.expense)" />
              </td>
              <td class="text-muted" :class="[CELL, OPTIONAL_COLUMNS.beneficiaries.cell]" data-test="row-beneficiaries">
                <ParticipantNames
                  :class="OPTIONAL_COLUMNS.beneficiaries.content"
                  :parts="beneficiariesOf(row.expense)"
                />
              </td>
              <td class="text-muted" :class="[CELL, OPTIONAL_COLUMNS.category.cell]">
                <span :class="OPTIONAL_COLUMNS.category.content">
                  <span v-if="categoryOf(row.expense)" aria-hidden="true">{{ categoryOf(row.expense)?.icon }}</span>
                  {{ kindOf(row.expense) }}
                </span>
              </td>
              <td class="text-muted" :class="[CELL, OPTIONAL_COLUMNS.split.cell]">
                <span :class="OPTIONAL_COLUMNS.split.content">{{ splitOf(row.expense) }}</span>
              </td>
              <td class="text-muted" :class="CELL">{{ formatCalendarDate(row.expense.date, locale) }}</td>
              <td class="text-end" :class="ACTIONS_CELL">
                <!-- Above the link that covers the row: a button for each action where the list is wide enough, a menu otherwise. -->
                <span class="relative -my-1 hidden gap-0.5 align-middle @6xl:inline-flex">
                  <button
                    v-for="action in actions"
                    :key="action.key"
                    type="button"
                    :aria-label="action.label"
                    :aria-keyshortcuts="action.hint?.ariaKeys"
                    :data-tooltip="action.label"
                    :data-action="action.key"
                    :class="[ICON_BUTTON, action.destructive ? DESTRUCTIVE_BUTTON : NEUTRAL_BUTTON]"
                    :data-test="`expense-${action.key}`"
                    @click="runAction(action.key, row.expense)"
                  >
                    <!-- eslint-disable-next-line vue/no-v-html -->
                    <svg
                      aria-hidden="true"
                      class="size-4"
                      :viewBox="ROW_ICONS[action.key].viewBox"
                      v-html="ROW_ICONS[action.key].body"
                    />
                  </button>
                </span>
                <button
                  type="button"
                  :aria-label="t('expenses.actions', { title: row.expense.title })"
                  :data-tooltip="t('expenses.actionsColumn')"
                  aria-haspopup="menu"
                  :aria-expanded="menuFor === row.expense.id"
                  class="relative -my-1 align-middle @6xl:hidden"
                  :class="[ICON_BUTTON, NEUTRAL_BUTTON]"
                  data-test="expense-actions"
                  @click="openMenu($event, row.expense)"
                >
                  <!-- eslint-disable-next-line vue/no-v-html -->
                  <svg
                    aria-hidden="true"
                    class="size-4"
                    :viewBox="ROW_ICONS.more.viewBox"
                    v-html="ROW_ICONS.more.body"
                  />
                </button>
              </td>
            </tr>
          </template>
          <tr v-if="heightAfter > 0" aria-hidden="true">
            <td :colspan="COLUMN_COUNT" class="p-0" :style="{ height: `${heightAfter}px` }" />
          </tr>
        </tbody>
      </table>
    </div>
  </UContextMenu>
  <UDropdownMenu
    :open="menuOpen"
    :items="menuItems"
    :content="{ align: 'end', onCloseAutoFocus: onMenuCloseAutoFocus }"
    @update:open="onMenuOpenChange"
  >
    <span aria-hidden="true" class="pointer-events-none fixed" :style="menuPlace" />
  </UDropdownMenu>
  <UTooltip
    v-if="tooltip !== undefined"
    :key="tooltip.id"
    :open="true"
    :content="{ side: 'top' }"
    :text="tooltip.text"
    :kbds="tooltip.keys"
    :ui="TOOLTIP_UI"
    @update:open="onTooltipOpenChange"
  >
    <span aria-hidden="true" class="pointer-events-none fixed" :style="tooltip.place" />
  </UTooltip>
  <ExpenseDeleteModal
    :expense="deleting"
    @confirm="confirmDeletion"
    @close="deleting = undefined"
    @close-auto-focus="focus.onDeletionClosed"
  />
</template>

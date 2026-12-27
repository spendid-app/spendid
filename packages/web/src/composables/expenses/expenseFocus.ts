import type { VirtualItem } from "@tanstack/vue-virtual";
import { useEventListener } from "@vueuse/core";
import { toValue, watch, type MaybeRefOrGetter } from "vue";
import { FOCUSED_ROW_GAP } from "../../config/expenses";
import { expenseRowKey, type ExpenseListRow } from "../../domain/expenses/expenseList";
import { useScrollArea } from "../shell/scrollArea";
import { useShortcuts } from "../shell/shortcuts";

interface ExpenseFocusOptions {
  /** The element around the whole list, its header included, which takes the focus of a row that leaves the screen. */
  root: MaybeRefOrGetter<HTMLElement | null>;
  rows: MaybeRefOrGetter<readonly ExpenseListRow[]>;
  /** The rows drawn, and where they are in the scroll area. */
  items: MaybeRefOrGetter<readonly VirtualItem[]>;
  /** Height of what stays over the rows at the top of the scroll area, in CSS pixels. */
  roomAbove: MaybeRefOrGetter<number>;
  /** Room to keep under a row that takes the focus, in CSS pixels. */
  roomBelow: number;
}

/** The expense that has the focus in a list that draws only a part of its rows. */
export interface ExpenseFocus {
  /** Key of the row that has the focus, or that had it when a dialog took it. */
  focusedRow: () => string | undefined;
}

/** Which way the arrows go through the list. */
type Direction = 1 | -1;

/**
 * Lets the arrows go through the expenses, over the headings, and follows the one that has the focus.
 *
 * The arrows work while the focus is in the list or nowhere, and are left to the browser elsewhere: they scroll the
 * panel of the group, or change a choice. An expense that leaves the screen loses the focus, so that nothing is done to
 * an expense out of sight, and the arrows start again from those in sight.
 */
export function useExpenseFocus(options: ExpenseFocusOptions): ExpenseFocus {
  const { root, rows, items, roomAbove, roomBelow } = options;
  const { area } = useScrollArea();
  let focusedRow: string | undefined;

  /** The position of the row that holds an element of the list. */
  function indexOf(element: EventTarget | null): number | undefined {
    const row = element instanceof Element ? element.closest<HTMLElement>("[data-index]") : null;

    return row !== null && toValue(root)?.contains(row) === true ? Number(row.dataset["index"]) : undefined;
  }

  useEventListener(
    () => toValue(root),
    "focusin",
    ({ target }) => {
      const index = indexOf(target);
      focusedRow = index === undefined ? undefined : expenseRowKey(toValue(rows)[index]);
    },
  );

  /* Before the rows are drawn again: the browser would give the focus to the page, whose keys do not scroll the list. */
  watch([(): readonly VirtualItem[] => toValue(items), (): readonly ExpenseListRow[] => toValue(rows)], () => {
    const isLeaving =
      indexOf(document.activeElement) !== undefined &&
      !toValue(items).some(({ index }) => expenseRowKey(toValue(rows)[index]) === focusedRow);

    if (isLeaving) {
      toValue(root)?.focus({ preventScroll: true });
    }
  });

  /** The expenses that nothing covers, in their order. */
  function indexesInSight(): number[] {
    if (area.value === null) {
      return [];
    }

    const { scrollTop, clientHeight } = area.value;
    const top = Math.floor(scrollTop) + toValue(roomAbove);

    return toValue(items)
      .filter(({ index }) => toValue(rows)[index]?.kind === "expense")
      .filter(({ start, end }) => Math.ceil(start) >= top && Math.floor(end) <= Math.ceil(scrollTop) + clientHeight)
      .map(({ index }) => index);
  }

  /** The expense to go to: the next one from that of the focus, or the first one in sight that way. */
  function nextIndex(direction: Direction): number | undefined {
    const inSight = indexesInSight();
    const current = indexOf(document.activeElement);

    if (current === undefined || !inSight.includes(current)) {
      return inSight.at(direction === 1 ? 0 : -1);
    }

    let next = current + direction;

    while (toValue(rows)[next]?.kind === "period") {
      next += direction;
    }

    return next;
  }

  /** Scrolls the list just enough to show a row. */
  function reveal(index: number): void {
    const item = toValue(items).find((each) => each.index === index);

    if (item === undefined || area.value === null) {
      return;
    }

    const { scrollTop, clientHeight } = area.value;
    const highest = item.start - toValue(roomAbove) - FOCUSED_ROW_GAP;
    const lowest = item.end + roomBelow - clientHeight;

    if (scrollTop > highest) {
      area.value.scrollTop = highest;
    } else if (scrollTop < lowest) {
      area.value.scrollTop = lowest;
    }
  }

  function focusRow(index: number): void {
    toValue(root)
      ?.querySelector<HTMLElement>(`[data-index="${index}"] a`)
      ?.focus({ preventScroll: true });
    reveal(index);
  }

  function go(direction: Direction): void {
    const next = nextIndex(direction);

    if (next === undefined) {
      return;
    }

    if (next < 0 && area.value !== null) {
      /* Shows the heading over the first expense. */
      area.value.scrollTop = 0;
    } else {
      focusRow(next);
    }
  }

  /** Whether the focus is in the list, or on nothing in particular: the page, or an area of it that a click focuses. */
  function isFree(target: EventTarget | null): boolean {
    const list = toValue(root);

    return target instanceof Element && list !== null && (target.contains(list) || list.contains(target));
  }

  /** Whether an element is the search over the list, which the arrow leaves for the first expense found. */
  function isSearch(target: EventTarget | null): boolean {
    return target instanceof Element && area.value?.contains(target) === true && target.matches('input[type="search"]');
  }

  useShortcuts(
    { nextExpense: () => go(1) },
    { when: ({ target }) => isFree(target) || isSearch(target), inField: isSearch },
  );
  useShortcuts({ previousExpense: () => go(-1) }, { when: ({ target }) => isFree(target) });

  return { focusedRow: () => focusedRow };
}

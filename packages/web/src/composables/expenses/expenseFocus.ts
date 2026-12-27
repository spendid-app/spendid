import type { VirtualItem } from "@tanstack/vue-virtual";
import type { Expense } from "@spendid/client";
import { useEventListener } from "@vueuse/core";
import {
  computed,
  inject,
  onScopeDispose,
  provide,
  shallowRef,
  toValue,
  watch,
  type ComputedRef,
  type InjectionKey,
  type MaybeRefOrGetter,
  type ShallowRef,
} from "vue";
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
}

/** The expense that has the focus in a list that draws only a part of its rows. */
export interface ExpenseFocus {
  /** The expense in sight whose row holds the focus right now, on its link or on one of its buttons. */
  focusedExpense: () => Expense | undefined;
  /** The expense after the one that has the focus, or that had it when a dialog took it, or else the one before. */
  successorOf: (expenseId: string) => string | undefined;
  /** Gives the focus to an expense, and tells whether the list has it. */
  focusExpense: (expenseId: string) => boolean;
}

/** What the drawing of a list needs to know of the focus. */
interface ExpenseRowsFocus {
  focus: ExpenseFocus;
  /** How far from the top of the scroll area the focus brings a row, as a length for `scroll-margin-top`. */
  focusTop: ComputedRef<string>;
  /** Whether a row has or had the focus, by its key. */
  hadFocus: (key: string) => boolean;
}

const LIST_FOCUS: InjectionKey<ShallowRef<ExpenseFocus | undefined>> = Symbol("listFocus");

/** Shares the focus of the list of the expenses below with the dialogs beside it. */
export function provideListFocus(): void {
  provide(LIST_FOCUS, shallowRef());
}

/** Reads the focus of the list of the expenses on the screen, `undefined` while none shows. */
export function useListFocus(): () => ExpenseFocus | undefined {
  const shared = inject(LIST_FOCUS, undefined);

  return () => shared?.value;
}

/** Which way the arrows go through the list. */
type Direction = 1 | -1;

/**
 * Puts the list at a position, where it stays.
 *
 * A scroll in progress, such as that of the Page Down key, would go on from there and take the row out of sight.
 * Setting a position only shifts it: another smooth scroll takes its place, and this one has nowhere to go.
 */
function scrollTo(list: HTMLElement, top: number): void {
  list.scrollTo({ top: list.scrollTop, behavior: "smooth" });
  list.scrollTop = top;
}

/**
 * Lets the arrows go through the expenses, over the headings, and follows the one that has the focus.
 *
 * The arrows work while the focus is in the list or nowhere, and are left to the browser elsewhere: they scroll the
 * panel of the group, or change a choice. Nothing is done to an expense out of sight, and the arrows start again from
 * those in sight. A row no longer drawn gives its focus to the list, as its element would pass to another expense.
 */
export function useExpenseFocus(options: ExpenseFocusOptions): ExpenseRowsFocus {
  const { root, rows, items, roomAbove } = options;
  const { area, content } = useScrollArea();
  const focusTop = computed(() => toValue(roomAbove) + FOCUSED_ROW_GAP);
  /** Key of the row that has the focus, or that had it when a dialog took it. */
  let focusedRow: string | undefined;
  /** Keys of the rows that have or had the focus. */
  const focused = new Set<string>();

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

      if (focusedRow !== undefined) {
        focused.add(focusedRow);
      }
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

  /** How much of a row shows, in CSS pixels, out of what stays at the top of the list and of what is under it. */
  function shownHeight({ start, end }: VirtualItem): number {
    if (area.value === null) {
      return 0;
    }

    const { scrollTop, clientHeight } = area.value;

    return Math.min(end, scrollTop + clientHeight) - Math.max(start, scrollTop + toValue(roomAbove));
  }

  /** The position of the expense that has the focus, `undefined` once it is out of sight. */
  function currentIndex(): number | undefined {
    const current = indexOf(document.activeElement);
    const item = toValue(items).find(({ index }) => index === current);

    return item !== undefined && shownHeight(item) > 0 ? current : undefined;
  }

  /** The expenses in sight, in their order: whole to the pixel that the scroll rounds, or cut in a list too low. */
  function indexesInSight(): number[] {
    const inSight = toValue(items).filter(
      (item) => toValue(rows)[item.index]?.kind === "expense" && shownHeight(item) > 0,
    );
    const whole = inSight.filter((item) => shownHeight(item) > item.size - 1);

    return (whole.length > 0 ? whole : inSight).map(({ index }) => index);
  }

  /** The position of the expense after or before another one, out of the list past its ends. */
  function neighborOf(index: number, direction: Direction): number {
    let neighbor = index + direction;

    while (toValue(rows)[neighbor]?.kind === "period") {
      neighbor += direction;
    }

    return neighbor;
  }

  /** The expense to go to: the next one from that of the focus, or the first one in sight that way. */
  function nextIndex(direction: Direction): number | undefined {
    const current = currentIndex();

    return current === undefined ? indexesInSight().at(direction === 1 ? 0 : -1) : neighborOf(current, direction);
  }

  /** Whether an arrow has somewhere to go: another expense, or the top of the list from the first one. */
  function canGo(direction: Direction): boolean {
    const next = nextIndex(direction);

    return next !== undefined && next < toValue(rows).length;
  }

  /** Room to keep under a row, in CSS pixels: the end of the content, over which the add button of a phone floats. */
  function roomBelow(): number {
    const padding = content.value === null ? 0 : Number.parseFloat(getComputedStyle(content.value).paddingBottom);

    return Math.max(FOCUSED_ROW_GAP, padding || 0);
  }

  /** Scrolls the list just enough to show a row, whose top goes first in a list too low for all of it. */
  function reveal(index: number): void {
    const item = toValue(items).find((each) => each.index === index);

    if (item === undefined || area.value === null) {
      return;
    }

    const { scrollTop, clientHeight } = area.value;
    const highest = item.start - focusTop.value;
    const lowest = Math.min(highest, item.end + roomBelow() - clientHeight);

    scrollTo(area.value, Math.min(highest, Math.max(lowest, scrollTop)));
  }

  function focusRow(index: number): void {
    toValue(root)?.querySelector<HTMLElement>(`[data-index="${index}"] a`)?.focus({ preventScroll: true });
    reveal(index);
  }

  function go(direction: Direction): void {
    const next = nextIndex(direction);

    if (next === undefined) {
      return;
    }

    if (next < 0 && area.value !== null) {
      /* Shows the heading over the first expense. */
      scrollTo(area.value, 0);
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
    { when: ({ target }) => (isFree(target) || isSearch(target)) && canGo(1), inField: isSearch },
  );
  useShortcuts({ previousExpense: () => go(-1) }, { when: ({ target }) => isFree(target) && canGo(-1) });

  function focusedExpense(): Expense | undefined {
    const row = toValue(rows)[currentIndex() ?? -1];

    return row?.kind === "expense" ? row.expense : undefined;
  }

  /** The position of an expense in the list, `undefined` when the list does not show it. */
  function indexOfExpense(expenseId: string): number | undefined {
    const index = toValue(rows).findIndex((row) => expenseRowKey(row) === expenseId);

    return index === -1 ? undefined : index;
  }

  function successorOf(expenseId: string): string | undefined {
    const index = indexOfExpense(expenseId);

    if (index === undefined || focusedRow !== expenseId) {
      return undefined;
    }

    const successor = toValue(rows)[neighborOf(index, 1)] ?? toValue(rows)[neighborOf(index, -1)];

    return successor === undefined ? undefined : expenseRowKey(successor);
  }

  function focusExpense(expenseId: string): boolean {
    const index = indexOfExpense(expenseId);

    if (index !== undefined) {
      focusRow(index);
    }

    return index !== undefined;
  }

  const focus: ExpenseFocus = { focusedExpense, successorOf, focusExpense };
  const shared = inject(LIST_FOCUS, undefined);

  if (shared !== undefined) {
    shared.value = focus;
    onScopeDispose(() => {
      /* The list that takes the place of this one, as the window gets wider, may have shared its own already. */
      if (shared.value === focus) {
        shared.value = undefined;
      }
    });
  }

  return { focus, focusTop: computed(() => `${focusTop.value}px`), hadFocus: (key) => focused.has(key) };
}

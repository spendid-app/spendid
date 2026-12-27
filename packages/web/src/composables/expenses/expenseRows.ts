import { parseDate } from "@internationalized/date";
import { computed, toValue, watch, type ComputedRef, type MaybeRefOrGetter } from "vue";
import { useI18n } from "vue-i18n";
import { EXPENSE_ROWS_OVERSCAN } from "../../config/expenses";
import { formatPeriodHeading } from "../../lib/dates";
import { expenseRowKey, type ExpenseListRow, type PeriodRow } from "../../domain/expenses/expenseList";
import type { ExpensePeriod } from "../../domain/expenses/expensePeriods";
import { createRowSlots } from "../../lib/rowSlots";
import { useScrollRows } from "../shell/scrollRows";
import { useExpenseFocus, type ExpenseFocus } from "./expenseFocus";

/** Expected heights of the rows of a list, in CSS pixels. */
type RowHeights = Readonly<Record<ExpenseListRow["kind"], number>>;

/** A row to draw, and its position in the whole list. */
interface DrawnRow {
  index: number;
  /** Key of the element that draws the row, which passes from a row that leaves the screen to one that comes. */
  key: string;
  row: ExpenseListRow;
}

/** What a list of expenses draws, whatever the shape of its rows. */
interface ExpenseRows {
  drawn: ComputedRef<DrawnRow[]>;
  /** Height of the rows left out above, in CSS pixels. */
  heightBefore: ComputedRef<number>;
  /** Height of the rows left out below, in CSS pixels. */
  heightAfter: ComputedRef<number>;
  measure: (element: unknown) => void;
  /** Heading of a period, which says when it is today, yesterday or to come. */
  periodText: (period: ExpensePeriod) => string;
  /** The period of the rows at the top, whose heading stays there, `undefined` while that heading is in its place. */
  stuckPeriod: ComputedRef<PeriodRow | undefined>;
  /** The expense that has the focus, which the arrows change. */
  focus: ExpenseFocus;
  /** How far from the top the focus brings a row, clear of what stays there, as a length for `scroll-margin-top`. */
  focusTop: ComputedRef<string>;
}

interface ExpenseRowsOptions {
  /** The element around the whole list, its header included, which takes the focus of a row that leaves the screen. */
  root: MaybeRefOrGetter<HTMLElement | null>;
  list: MaybeRefOrGetter<HTMLElement | null>;
  rows: MaybeRefOrGetter<readonly ExpenseListRow[]>;
  /** The current calendar date, from which the periods of the rows are counted. */
  today: MaybeRefOrGetter<string>;
  heights: RowHeights;
  /** The heading of the period at the top, drawn over the rows, which the heading of the next one pushes up. */
  stuckHeading: MaybeRefOrGetter<HTMLElement | null>;
  /** Distance from the top of the scroll area to where the heading of the period stays, in CSS pixels. */
  stickAt: number;
}

/** Draws the part of a list of expenses that the window shows, and lets the keyboard go through it. */
export function useExpenseRows(options: ExpenseRowsOptions): ExpenseRows {
  const { root, list, rows, heights, stuckHeading, stickAt } = options;
  const { t, locale } = useI18n();
  const yesterday = computed(() => parseDate(toValue(options.today)).subtract({ days: 1 }).toString());

  const { items, heightBefore, heightAfter, measure, scrollOffset } = useScrollRows({
    list,
    count: () => toValue(rows).length,
    estimateHeight: (index) => heights[toValue(rows)[index]?.kind ?? "expense"],
    keyOf: (index) => expenseRowKey(toValue(rows)[index]),
    overscan: EXPENSE_ROWS_OVERSCAN,
  });
  const focus = useExpenseFocus({
    root,
    rows,
    items,
    roomAbove: () => stickAt + (toValue(rows)[0]?.kind === "period" ? heights.period : 0),
  });

  /** Position of the heading of the period of each row. */
  const periodIndexes = computed(() => {
    let period = -1;

    return toValue(rows).map((row, index) => {
      if (row.kind === "period") {
        period = index;
      }

      return period;
    });
  });

  const slotsOf = createRowSlots();
  const drawn = computed(() => {
    const shown = items.value.flatMap(({ index }) => {
      const row = toValue(rows)[index];

      return row === undefined ? [] : [{ index, row }];
    });
    const keys = slotsOf(
      shown.map(({ row }) => ({ id: expenseRowKey(row), kind: row.kind })),
      focus.focusedRow(),
    );

    return shown.map(({ index, row }, position) => ({ index, key: keys[position] ?? expenseRowKey(row), row }));
  });

  /**
   * The period of the first row under the line where headings stay, and how far the heading of the next one pushes it up.
   *
   * One heading over the rows, rather than headings that each stay: those would pile up and show through one another.
   * None shows while the heading of the list is itself at the line or under it: a browser that lets the list bounce at its
   * top moves the rows alone, and the heading would show twice.
   * It is worked out from where the rows are known to be, without reading the page, which would lay it out again.
   */
  const stuck = computed((): { period: PeriodRow | undefined; push: number } => {
    const line = scrollOffset.value + stickAt;
    let top: number | undefined;
    let isInPlace = false;
    let nextStart: number | undefined;

    for (const { index, start, end } of items.value) {
      if (top === undefined) {
        top = end > line ? index : undefined;
        isInPlace = top !== undefined && start >= line && toValue(rows)[index]?.kind === "period";
      } else if (toValue(rows)[index]?.kind === "period") {
        nextStart = start;
        break;
      }
    }

    const period = top === undefined || isInPlace ? undefined : toValue(rows)[periodIndexes.value[top] ?? -1];

    return {
      period: period?.kind === "period" ? period : undefined,
      push: nextStart === undefined ? 0 : Math.min(0, nextStart - line - heights.period),
    };
  });

  /* Moved on the page itself: a change of the list at each frame of a scroll would draw its rows again. */
  watch(
    () => stuck.value.push,
    (push) => {
      const heading = toValue(stuckHeading);

      if (heading !== null) {
        heading.style.transform = push < 0 ? `translateY(${push}px)` : "";
      }
    },
    { flush: "post" },
  );

  function periodText({ first, last }: ExpensePeriod): string {
    if (last === null) {
      return t("expenses.upcoming");
    }

    const today = toValue(options.today);
    const heading = formatPeriodHeading(first, last, today, locale.value);

    if (first === today) {
      return t("expenses.today", { date: heading });
    }

    return first === yesterday.value ? t("expenses.yesterday", { date: heading }) : heading;
  }

  return {
    drawn,
    heightBefore,
    heightAfter,
    measure,
    periodText,
    stuckPeriod: computed(() => stuck.value.period),
    focus,
    focusTop: focus.focusTop,
  };
}

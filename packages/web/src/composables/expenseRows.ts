import { computed, toValue, watch, type ComputedRef, type MaybeRefOrGetter } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute } from "vue-router";
import { EXPENSE_ROWS_OVERSCAN } from "../config/expenses";
import { calendarDateOf, formatDayHeading } from "../dates";
import type { DayRow, ExpenseListRow } from "../expenseList";
import { groupScreenOf } from "../router/groupScreen";
import { createRowSlots } from "../rowSlots";
import { useScrollRows } from "./scrollRows";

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
  /** Heading of a day, which says when it is today or yesterday. */
  dayText: (date: string) => string;
  /** Whether the route shows this expense, beside the list. */
  isOpen: (expenseId: string) => boolean;
  /** Whether an expense is open: the next one takes its place in the history, so that going back leaves both. */
  replaces: ComputedRef<boolean>;
  /** The day of the rows at the top, whose heading stays there, `undefined` until the rows are drawn. */
  stuckDay: ComputedRef<DayRow | undefined>;
}

interface ExpenseRowsOptions {
  list: MaybeRefOrGetter<HTMLElement | null>;
  rows: MaybeRefOrGetter<readonly ExpenseListRow[]>;
  heights: RowHeights;
  /** The heading of the day at the top, drawn over the rows, which the heading of the next day pushes up. */
  stuckHeading: MaybeRefOrGetter<HTMLElement | null>;
  /** Distance from the top of the scroll area to where the heading of the day stays, in CSS pixels. */
  stickAt: number;
}

function keyOf(row: ExpenseListRow | undefined): string {
  if (row === undefined) {
    return "";
  }

  return row.kind === "day" ? row.date : row.expense.id;
}

function dayBefore(instant: Date): Date {
  return new Date(instant.getFullYear(), instant.getMonth(), instant.getDate() - 1);
}

/** Draws the part of a list of expenses that the window shows, and tells which expense is open. */
export function useExpenseRows(options: ExpenseRowsOptions): ExpenseRows {
  const { list, rows, heights, stuckHeading, stickAt } = options;
  const { t, locale } = useI18n();
  const route = useRoute();

  const { items, heightBefore, heightAfter, measure, scrollOffset } = useScrollRows({
    list,
    count: () => toValue(rows).length,
    estimateHeight: (index) => heights[toValue(rows)[index]?.kind ?? "expense"],
    keyOf: (index) => keyOf(toValue(rows)[index]),
    overscan: EXPENSE_ROWS_OVERSCAN,
  });

  /** Position of the heading of the day of each row. */
  const dayIndexes = computed(() => {
    let day = -1;

    return toValue(rows).map((row, index) => {
      if (row.kind === "day") {
        day = index;
      }

      return day;
    });
  });

  const slotsOf = createRowSlots();
  const drawn = computed(() => {
    const shown = items.value.flatMap(({ index }) => {
      const row = toValue(rows)[index];

      return row === undefined ? [] : [{ index, row }];
    });
    const keys = slotsOf(shown.map(({ row }) => ({ id: keyOf(row), kind: row.kind })));

    return shown.map(({ index, row }, position) => ({ index, key: keys[position] ?? keyOf(row), row }));
  });

  /**
   * The day of the first row under the line where headings stay, and how far the heading of the next day pushes it up.
   *
   * One heading over the rows, rather than headings that each stay: those would pile up and show through one another.
   * It is worked out from where the rows are known to be, without reading the page, which would lay it out again.
   */
  const stuck = computed((): { day: DayRow | undefined; push: number } => {
    const line = scrollOffset.value + stickAt;
    let top: number | undefined;
    let nextStart: number | undefined;

    for (const { index, start, end } of items.value) {
      if (top === undefined) {
        top = end > line ? index : undefined;
      } else if (toValue(rows)[index]?.kind === "day") {
        nextStart = start;
        break;
      }
    }

    const day = top === undefined ? undefined : toValue(rows)[dayIndexes.value[top] ?? -1];

    return {
      day: day?.kind === "day" ? day : undefined,
      push: nextStart === undefined ? 0 : Math.min(0, nextStart - line - heights.day),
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

  function dayText(date: string): string {
    const now = new Date();
    const today = calendarDateOf(now);
    const heading = formatDayHeading(date, today, locale.value);

    if (date === today) {
      return t("expenses.today", { date: heading });
    }

    return date === calendarDateOf(dayBefore(now)) ? t("expenses.yesterday", { date: heading }) : heading;
  }

  return {
    drawn,
    heightBefore,
    heightAfter,
    measure,
    dayText,
    isOpen: (expenseId) => route.params["expenseId"] === expenseId,
    replaces: computed(() => groupScreenOf(route).kind === "expense"),
    stuckDay: computed(() => stuck.value.day),
  };
}

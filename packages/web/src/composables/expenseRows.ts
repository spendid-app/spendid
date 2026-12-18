import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute } from "vue-router";
import { EXPENSE_ROWS_OVERSCAN } from "../config/expenses";
import { calendarDateOf, formatDayHeading } from "../dates";
import type { ExpenseListRow } from "../expenseList";
import { groupScreenOf } from "../router/groupScreen";
import { useScrollRows } from "./scrollRows";

/** Expected heights of the rows of a list, in CSS pixels. */
type RowHeights = Readonly<Record<ExpenseListRow["kind"], number>>;

/** A row to draw, and its position in the whole list. */
interface DrawnRow {
  index: number;
  key: string;
  row: ExpenseListRow;
}

/** What a list of expenses draws, whatever the shape of its rows. */
interface ExpenseRows {
  /**
   * The rows to draw, by their position.
   *
   * The heading of the day at the top comes first even when it scrolled out of what is drawn, so that it stays in sight.
   */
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
}

interface ExpenseRowsOptions {
  list: MaybeRefOrGetter<HTMLElement | null>;
  rows: MaybeRefOrGetter<readonly ExpenseListRow[]>;
  heights: RowHeights;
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
export function useExpenseRows({ list, rows, heights }: ExpenseRowsOptions): ExpenseRows {
  const { t, locale } = useI18n();
  const route = useRoute();

  const { items, heightBefore, heightAfter, measure } = useScrollRows({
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

  /** The heading of the day of the first row drawn, when it is not drawn itself. */
  const pinnedDay = computed((): DrawnRow | undefined => {
    const first = items.value[0]?.index;

    if (first === undefined) {
      return undefined;
    }

    const index = dayIndexes.value[first] ?? -1;
    const row = toValue(rows)[index];

    return index === first || row === undefined ? undefined : { index, key: keyOf(row), row };
  });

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
    drawn: computed(() => {
      const drawn = items.value.flatMap(({ index }) => {
        const row = toValue(rows)[index];

        return row === undefined ? [] : [{ index, key: keyOf(row), row }];
      });

      return pinnedDay.value === undefined ? drawn : [pinnedDay.value, ...drawn];
    }),
    /* The pinned heading takes its height out of the space left above. */
    heightBefore: computed(() => Math.max(0, heightBefore.value - (pinnedDay.value === undefined ? 0 : heights.day))),
    heightAfter,
    measure,
    dayText,
    isOpen: (expenseId) => route.params["expenseId"] === expenseId,
    replaces: computed(() => groupScreenOf(route).kind === "expense"),
  };
}

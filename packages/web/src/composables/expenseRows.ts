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
    drawn: computed(() =>
      items.value.flatMap(({ index }) => {
        const row = toValue(rows)[index];

        return row === undefined ? [] : [{ index, key: keyOf(row), row }];
      }),
    ),
    heightBefore,
    heightAfter,
    measure,
    dayText,
    isOpen: (expenseId) => route.params["expenseId"] === expenseId,
    replaces: computed(() => groupScreenOf(route).kind === "expense"),
  };
}

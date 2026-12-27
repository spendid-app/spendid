import {
  endOfMonth,
  endOfWeek,
  endOfYear,
  parseDate,
  startOfMonth,
  startOfWeek,
  startOfYear,
  type CalendarDate,
} from "@internationalized/date";
import { EXPENSE_PERIOD_LIMITS } from "../../config/expenses";

/** The days that a heading of the list of expenses covers, both included. */
export interface ExpensePeriod {
  /** Calendar date of its first day (`2026-12-05`). */
  readonly first: string;
  /** Calendar date of its last day, `null` for the days to come, which have no end. */
  readonly last: string | null;
}

/** Whether a period covers a calendar date. */
export function covers({ first, last }: ExpensePeriod, date: string): boolean {
  return first <= date && (last === null || date <= last);
}

function earliest(a: CalendarDate, b: CalendarDate): CalendarDate {
  return a.compare(b) <= 0 ? a : b;
}

function periodBetween(first: CalendarDate, last: CalendarDate): ExpensePeriod {
  return { first: first.toString(), last: last.toString() };
}

/**
 * Makes what finds the period of a date, coarser as the date gets older: a day, a week, a month, then a year.
 *
 * The periods are those of the calendar. Where two of them overlap, the finest one keeps the days, and the other one
 * ends before it, so that a date is in one period only.
 *
 * @param today - The current calendar date.
 * @param locale - Locale of the display, which says on which day a week starts.
 */
export function createPeriodFinder(today: string, locale: string): (date: string) => ExpensePeriod {
  const { days, weeks, months } = EXPENSE_PERIOD_LIMITS;
  const currentDay = parseDate(today);
  const oldestDay = currentDay.subtract({ days: days - 1 });
  const oldestWeek = earliest(oldestDay, startOfWeek(currentDay, locale).subtract({ weeks: weeks - 1 }));
  const oldestMonth = earliest(oldestWeek, startOfMonth(currentDay).subtract({ months: months - 1 }));

  return (date) => {
    const day = parseDate(date);

    if (day.compare(currentDay) > 0) {
      return { first: currentDay.add({ days: 1 }).toString(), last: null };
    }

    if (day.compare(oldestDay) >= 0) {
      return periodBetween(day, day);
    }

    if (day.compare(oldestWeek) >= 0) {
      return periodBetween(startOfWeek(day, locale), earliest(endOfWeek(day, locale), oldestDay.subtract({ days: 1 })));
    }

    if (day.compare(oldestMonth) >= 0) {
      return periodBetween(startOfMonth(day), earliest(endOfMonth(day), oldestWeek.subtract({ days: 1 })));
    }

    return periodBetween(startOfYear(day), earliest(endOfYear(day), oldestMonth.subtract({ days: 1 })));
  };
}

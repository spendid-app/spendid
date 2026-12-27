import { endOfMonth, endOfYear, parseDate, startOfMonth, startOfYear } from "@internationalized/date";
import { memoize } from "./memoize";

/** Days in a calendar month and months in a year are written with two digits (`2026-12-05`). */
const DATE_PART_LENGTH = 2;

const calendarDateFormatter = memoize(
  (locale: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }),
);

/**
 * Formats a calendar date (`2026-12-05`) for display.
 *
 * A calendar date has no time zone: it is read and written in UTC, so that no zone moves it to another day.
 *
 * @param date - The date, as the API writes it.
 * @param locale - Locale of the display.
 */
export function formatCalendarDate(date: string, locale: string): string {
  return calendarDateFormatter(locale).format(new Date(date));
}

/** Formats the days between two calendar dates, both included, in the shortest way the locale has. */
export function formatCalendarRange(first: string, last: string, locale: string): string {
  return calendarDateFormatter(locale).formatRange(new Date(first), new Date(last));
}

/** The formatters of a heading: without the year, for the current one, and with it. */
interface HeadingFormatters {
  readonly withoutYear: Intl.DateTimeFormat;
  readonly withYear: Intl.DateTimeFormat;
}

function headingFormatters(locale: string, parts: Intl.DateTimeFormatOptions): HeadingFormatters {
  const options = { ...parts, timeZone: "UTC" };

  return {
    withoutYear: new Intl.DateTimeFormat(locale, options),
    withYear: new Intl.DateTimeFormat(locale, { ...options, year: "numeric" }),
  };
}

const dayHeadingFormatters = memoize((locale: string) =>
  headingFormatters(locale, { weekday: "long", month: "long", day: "numeric" }),
);
const daysHeadingFormatters = memoize((locale: string) => headingFormatters(locale, { month: "long", day: "numeric" }));
const monthsHeadingFormatters = memoize((locale: string) => headingFormatters(locale, { month: "long" }));
const yearHeadingFormatter = memoize(
  (locale: string) => new Intl.DateTimeFormat(locale, { year: "numeric", timeZone: "UTC" }),
);

function yearOf(date: string): string | undefined {
  return date.split("-")[0];
}

/**
 * Formats a calendar date as the heading of a day, with its year only when it is not the current one.
 *
 * @param date - The date, as the API writes it.
 * @param today - The current date, in the same form.
 * @param locale - Locale of the display.
 */
function formatDayHeading(date: string, today: string, locale: string): string {
  const { withoutYear, withYear } = dayHeadingFormatters(locale);

  return (yearOf(date) === yearOf(today) ? withoutYear : withYear).format(new Date(date));
}

/**
 * Formats the days between two calendar dates, both included, as the heading of a period.
 *
 * Whole months and a whole year are named; other days are written from the first to the last. The year of the days
 * shows only when it is not the current one.
 *
 * @param first - First day, as the API writes it.
 * @param last - Last day, in the same form.
 * @param today - The current date, in the same form.
 * @param locale - Locale of the display.
 */
export function formatPeriodHeading(first: string, last: string, today: string, locale: string): string {
  if (first === last) {
    return formatDayHeading(first, today, locale);
  }

  const start = parseDate(first);
  const end = parseDate(last);

  if (start.compare(startOfYear(end)) === 0 && end.compare(endOfYear(start)) === 0) {
    return yearHeadingFormatter(locale).format(new Date(first));
  }

  const isWholeMonths = start.compare(startOfMonth(start)) === 0 && end.compare(endOfMonth(end)) === 0;
  const { withoutYear, withYear } = (isWholeMonths ? monthsHeadingFormatters : daysHeadingFormatters)(locale);
  const isCurrentYear = yearOf(first) === yearOf(today) && yearOf(last) === yearOf(today);

  return (isCurrentYear ? withoutYear : withYear).formatRange(new Date(first), new Date(last));
}

/** Formats an instant (an ISO 8601 date and time) as the day it falls on for the user. */
export function formatInstantDay(instant: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(instant));
}

/** The calendar date of an instant for the user, as the API writes it (`2026-12-05`). */
export function calendarDateOf(instant: Date): string {
  const month = String(instant.getMonth() + 1).padStart(DATE_PART_LENGTH, "0");
  const day = String(instant.getDate()).padStart(DATE_PART_LENGTH, "0");

  return `${instant.getFullYear()}-${month}-${day}`;
}

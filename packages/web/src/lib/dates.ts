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

/** Gives the formatters of the heading of a day: without the year, for the current one, and with it. */
const dayHeadingFormatters = memoize((locale: string) => {
  const options = { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" } as const;

  return {
    withoutYear: new Intl.DateTimeFormat(locale, options),
    withYear: new Intl.DateTimeFormat(locale, { ...options, year: "numeric" }),
  };
});

/**
 * Formats a calendar date as the heading of a day, with its year only when it is not the current one.
 *
 * @param date - The date, as the API writes it.
 * @param today - The current date, in the same form.
 * @param locale - Locale of the display.
 */
export function formatDayHeading(date: string, today: string, locale: string): string {
  const [year] = date.split("-");
  const [currentYear] = today.split("-");

  const { withoutYear, withYear } = dayHeadingFormatters(locale);

  return (year === currentYear ? withoutYear : withYear).format(new Date(date));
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

/** Milliseconds in one second. */
export const MS_PER_SECOND = 1000;

/** Milliseconds in one minute. */
export const MS_PER_MINUTE = 60 * MS_PER_SECOND;

/** Milliseconds in one hour. */
export const MS_PER_HOUR = 60 * MS_PER_MINUTE;

/** Milliseconds in one day of 24 hours, the unit of the retention delays. */
export const MS_PER_DAY = 24 * MS_PER_HOUR;

/** Reads the current time, in milliseconds since the epoch. */
export type Clock = () => number;

/** Writes a time, in milliseconds since the epoch, as an ISO 8601 text in UTC. */
export function isoTime(milliseconds: number): string {
  return new Date(milliseconds).toISOString();
}

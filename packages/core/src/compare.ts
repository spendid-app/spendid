import type { Comparison } from "./money/operations";

/**
 * Compares two values of the same ordered type, strings code unit by code unit and integers by value.
 *
 * Usable as an `Array.prototype.sort` comparator.
 *
 * @returns `-1` if `a` comes first, `0` if they are equal, `1` if `b` comes first.
 */
export function compareOrdered<T extends bigint | string>(a: T, b: T): Comparison {
  if (a < b) {
    return -1;
  }

  return a > b ? 1 : 0;
}

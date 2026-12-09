/**
 * Compares two texts code unit by code unit, usable as an `Array.prototype.sort` comparator.
 *
 * The order does not depend on the locale or on the collation of a database, so that every run and every engine sorts
 * the same way.
 *
 * @returns A negative number if `first` comes first, zero if both are equal, a positive number otherwise.
 */
export function compareText(first: string, second: string): number {
  if (first === second) {
    return 0;
  }

  return first < second ? -1 : 1;
}

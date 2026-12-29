/**
 * Tells whether arrays and objects are nested in a value beyond a number of levels.
 *
 * It never goes below that number, so that a value of any depth cannot exhaust the call stack.
 *
 * @param value - Value parsed from JSON.
 * @param maxDepth - Levels allowed: 0 for a lone value, 1 for an array or an object of lone values.
 */
export function isNestedDeeperThan(value: unknown, maxDepth: number): boolean {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  return maxDepth === 0 || Object.values(value).some((child) => isNestedDeeperThan(child, maxDepth - 1));
}

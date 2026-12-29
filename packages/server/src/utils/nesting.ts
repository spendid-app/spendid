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

  if (maxDepth === 0) {
    return true;
  }

  // An array is walked as it is: Object.values is very slow on a wide one in Bun.
  const children: readonly unknown[] = Array.isArray(value) ? value : Object.values(value);

  return children.some((child) => isNestedDeeperThan(child, maxDepth - 1));
}

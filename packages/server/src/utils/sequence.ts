/**
 * Runs an asynchronous operation on each item, one after the other, in the order of the items.
 *
 * The queries of a transaction run one at a time on its connection, and a step may depend on the end of the previous
 * one: running them in sequence keeps that order explicit, where `Promise.all` would start them all at once.
 *
 * @param operation - Operation run on one item once the previous one has resolved.
 * @returns The results, in the order of the items.
 * @throws The error of the first operation that rejects; the operations after it do not run.
 */
export async function mapInSequence<Item, Result>(
  items: readonly Item[],
  operation: (item: Item) => Promise<Result>,
): Promise<Result[]> {
  const results: Result[] = [];

  for (const item of items) {
    results.push(await operation(item));
  }

  return results;
}

/** Adds up numbers; `0` for none. */
export function sum(numbers: readonly number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}

/** Counts the results that are `true`, such as those of a job that tells for each item whether it did something. */
export function countTrue(results: readonly boolean[]): number {
  return results.filter(Boolean).length;
}

/** Tells whether two of the values are the same, compared as the members of a `Set` are. */
export function hasDuplicates(values: readonly unknown[]): boolean {
  return new Set(values).size !== values.length;
}

/** Lists a value that may be absent, as a list of one value, or of none for `null`. */
export function listIfPresent<Value>(value: Value | null): Value[] {
  return value === null ? [] : [value];
}

/**
 * Cuts items into chunks, such as the identifiers of a query that may only bind so many parameters.
 *
 * @param size - Number of items of a chunk at most, at least 1.
 * @returns The chunks, in the order of the items; none for no item.
 */
export function chunksOf<Item>(items: readonly Item[], size: number): Item[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}

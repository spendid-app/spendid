/**
 * Runs an asynchronous operation on each item, one after the other, in the order of the items.
 *
 * The queries of a transaction run one at a time on its connection, and a step may depend on the end of the previous
 * one: running them in sequence keeps that order explicit, where `Promise.all` would start them all at once.
 *
 * @param items - Items to run the operation on.
 * @param operation - Operation run on one item once the previous one has resolved.
 * @returns The results, in the order of the items.
 * @throws The error of the first operation that rejects; the operations after it do not run.
 */
export async function mapInSequence<Item, Result>(
  items: readonly Item[],
  operation: (item: Item) => Promise<Result>,
): Promise<Result[]> {
  return await items.reduce<Promise<Result[]>>(async function runAfter(previous, item): Promise<Result[]> {
    const results = await previous;

    results.push(await operation(item));

    return results;
  }, Promise.resolve([]));
}

/**
 * Cuts items into chunks, such as the identifiers of a query that may only bind so many parameters.
 *
 * @param items - Items to cut.
 * @param size - Number of items of a chunk at most, at least 1.
 * @returns The chunks, in the order of the items; none for no item.
 */
export function chunksOf<Item>(items: readonly Item[], size: number): Item[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}

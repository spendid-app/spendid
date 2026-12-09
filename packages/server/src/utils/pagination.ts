/** One page cut from the rows read for it. */
export type CutPage<T> = {
  /** The first `limit` rows. */
  readonly items: T[];
  /** Whether a row beyond the page exists. */
  readonly hasMore: boolean;
};

/**
 * Cuts a page from rows read with one more row than the page holds.
 *
 * @param rows - Up to `limit + 1` rows: the extra one only tells that the page is not the last.
 * @param limit - Size of the page.
 * @returns The first `limit` rows, and whether `rows` held more.
 */
export function cutPage<T>(rows: readonly T[], limit: number): CutPage<T> {
  return {
    items: rows.slice(0, limit),
    hasMore: rows.length > limit,
  };
}

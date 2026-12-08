import type { KyselyPlugin } from "kysely";

/** Plugin that counts the queries run through a database. */
export type QueryCounter = KyselyPlugin & {
  /** Number of the queries run so far, transactions included. */
  readonly count: () => number;
};

/**
 * Counts the queries that run through a database, transactions included.
 *
 * @returns The plugin, to install with `db.withPlugin`.
 */
export function queryCounter(): QueryCounter {
  let queries = 0;

  return {
    transformQuery: (args) => {
      queries += 1;

      return args.node;
    },
    transformResult: async (args) => await Promise.resolve(args.result),
    count: () => queries,
  };
}

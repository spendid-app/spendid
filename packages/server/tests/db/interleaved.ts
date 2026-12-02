import { SelectQueryNode } from "kysely";
import type {
  Kysely,
  KyselyPlugin,
  PluginTransformQueryArgs,
  PluginTransformResultArgs,
  QueryResult,
  RootOperationNode,
  Transaction,
  UnknownRow,
} from "kysely";

/** Tells which select an interleaved action follows. */
export type SelectMatcher = (select: SelectQueryNode) => boolean;

/** Runs an action once, after the first select that matches answers and before its caller reads the rows. */
class AfterFirstSelect implements KyselyPlugin {
  readonly #matches: SelectMatcher;
  readonly #matched = new WeakSet<object>();
  #action: (() => Promise<void>) | undefined;

  constructor(matches: SelectMatcher, action: () => Promise<void>) {
    this.#matches = matches;
    this.#action = action;
  }

  transformQuery({ node, queryId }: PluginTransformQueryArgs): RootOperationNode {
    if (SelectQueryNode.is(node) && this.#matches(node)) {
      this.#matched.add(queryId);
    }

    return node;
  }

  async transformResult({ result, queryId }: PluginTransformResultArgs): Promise<QueryResult<UnknownRow>> {
    const action = this.#action;

    if (action !== undefined && this.#matched.has(queryId)) {
      this.#action = undefined;
      await action();
    }

    return result;
  }
}

/**
 * Matches the selects of one table.
 *
 * @param table - Table the select reads from.
 */
export function selectOf(table: string): SelectMatcher {
  return (select) => JSON.stringify(select.from).includes(`"name":"${table}"`);
}

/**
 * Matches the ordered selects of one table, such as the read of a page or of a list of rows to work on.
 *
 * @param table - Table the select reads from.
 */
export function orderedSelectOf(table: string): SelectMatcher {
  const ofTable = selectOf(table);

  return (select) => select.orderBy !== undefined && ofTable(select);
}

/**
 * Wraps a database so that a test can act between two statements of the code under test, as another writer would.
 *
 * The action runs once, in the middle of the transaction of the select if it has one.
 *
 * @param db - Database to wrap, which stays usable as it is.
 * @param matches - Select after which the action runs.
 * @param action - What happens meanwhile.
 * @returns The database to give to the code under test.
 */
export function actingAfter<Schema>(
  db: Kysely<Schema>,
  matches: SelectMatcher,
  action: () => Promise<void>,
): Kysely<Schema> {
  return db.withPlugin(new AfterFirstSelect(matches, action));
}

/**
 * Wraps a database so that a test can act just before its next write transaction starts.
 *
 * It stands for a writer that commits after the code under test read something and before its transaction. The action
 * runs once, outside any transaction, so it may write on either engine. A read transaction, which sets its isolation
 * level first, does not run it.
 *
 * @param db - Database to wrap, which stays usable as it is.
 * @param action - What happens meanwhile.
 * @returns The database to give to the code under test.
 */
export function actingBeforeTransaction<Schema>(db: Kysely<Schema>, action: () => Promise<void>): Kysely<Schema> {
  let pending: (() => Promise<void>) | undefined = action;
  const wrapped = db.withoutPlugins();
  const startTransaction = wrapped.transaction.bind(wrapped);

  wrapped.transaction = function transactionAfterAction() {
    const transaction = startTransaction();
    const execute = transaction.execute.bind(transaction);

    transaction.execute = async function executeAfterAction<Result>(
      work: (trx: Transaction<Schema>) => Promise<Result>,
    ): Promise<Result> {
      const due = pending;

      pending = undefined;
      await due?.();

      return await execute(work);
    };

    return transaction;
  };

  return wrapped;
}

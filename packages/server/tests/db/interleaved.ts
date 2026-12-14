import { setImmediate } from "node:timers/promises";
import { SelectQueryNode, TableNode, sql } from "kysely";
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
import type { Database } from "../../src/db/schema";
import type { TestDatabase } from "./databases";

/** Pause between two looks for a PostgreSQL backend that waits for a lock. */
const LOCK_POLL_MS = 5;

/** Tells which select an interleaved action follows. */
export type SelectMatcher = (select: SelectQueryNode) => boolean;

/** Runs an action once, after the first select that matches answers and before its caller reads the rows. */
export class AfterFirstSelect implements KyselyPlugin {
  readonly #matches: SelectMatcher;
  readonly #matched = new WeakSet<object>();
  #action: (() => Promise<void>) | undefined;
  #hasRun = false;

  constructor(matches: SelectMatcher, action: () => Promise<void>) {
    this.#matches = matches;
    this.#action = action;
  }

  /**
   * Whether the action ran to its end.
   *
   * For a test whose assertions also hold without the action. It stays false when the action threw, even if the code
   * under test caught the error.
   */
  get hasRun(): boolean {
    return this.#hasRun;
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
      this.#hasRun = true;
    }

    return result;
  }
}

/**
 * Matches the selects of one table.
 *
 * @param table - Table the select reads from.
 */
export function selectOf(table: keyof Database): SelectMatcher {
  return (select) =>
    (select.from?.froms ?? []).some((from) => TableNode.is(from) && from.table.identifier.name === table);
}

/**
 * Matches the ordered selects of one table, such as the read of a page or of a list of rows to work on.
 *
 * @param table - Table the select reads from.
 */
export function orderedSelectOf(table: keyof Database): SelectMatcher {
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

/** Tells whether the one connection of a SQLite database answers, which no transaction in progress lets it do. */
async function isConnectionFree(database: TestDatabase): Promise<boolean> {
  const answer = sql`select 1`.execute(database.db).then(() => true);

  // SQLite answers at once: a query still pending by the next turn of the event loop waits for a transaction.
  return await Promise.race([answer, setImmediate(false)]);
}

async function isBackendWaitingForLock(database: TestDatabase): Promise<boolean> {
  const { rows } = await sql`
    select pid from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'
  `.execute(database.db);

  return rows.length > 0;
}

/**
 * Lets a concurrent write go as far as the code under test allows, for the action of an interleaving.
 *
 * It returns once the write has committed, or once the database is seen holding it back: by the transaction in progress
 * on SQLite, by a lock on PostgreSQL. No fixed delay decides it, so a slow machine gives the same outcome.
 *
 * @param database - Database the write runs on, not wrapped by the interleaving.
 * @param write - Write already started. When it is held back, the caller awaits it after the code under test.
 */
export async function commitUnlessHeld(database: TestDatabase, write: Promise<unknown>): Promise<void> {
  if (database.kind === "sqlite") {
    if (await isConnectionFree(database)) {
      await write;
    }

    return;
  }

  const committed = write.then(() => true);

  // Only the timeout of the test bounds the loop: a write neither committed nor held back is still on its way.
  while (!(await Promise.race([committed, Bun.sleep(LOCK_POLL_MS).then(() => false)]))) {
    if (await isBackendWaitingForLock(database)) {
      return;
    }
  }
}

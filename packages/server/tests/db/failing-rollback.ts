import { RawNode } from "kysely";
import type {
  KyselyPlugin,
  PluginTransformQueryArgs,
  PluginTransformResultArgs,
  QueryResult,
  RootOperationNode,
  UnknownRow,
} from "kysely";

/** Savepoint that no transaction of the tests ever creates. */
const MISSING_SAVEPOINT = "missing_savepoint";

/**
 * Makes every rollback to a savepoint fail on the database itself, as a lost savepoint would.
 *
 * The rollback is sent to a savepoint that does not exist: PostgreSQL then refuses every other query of the
 * transaction, while SQLite goes on with the writes of the part still in it.
 */
export class FailingRollbackPlugin implements KyselyPlugin {
  transformQuery(args: PluginTransformQueryArgs): RootOperationNode {
    if (RawNode.is(args.node) && args.node.sqlFragments.some((fragment) => fragment.startsWith("rollback to"))) {
      return RawNode.create([`rollback to savepoint ${MISSING_SAVEPOINT}`], []);
    }

    return args.node;
  }

  transformResult(args: PluginTransformResultArgs): Promise<QueryResult<UnknownRow>> {
    return Promise.resolve(args.result);
  }
}

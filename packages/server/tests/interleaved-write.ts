import { SelectQueryNode, TableNode } from "kysely";
import type {
  KyselyPlugin,
  PluginTransformQueryArgs,
  PluginTransformResultArgs,
  QueryId,
  QueryResult,
  RootOperationNode,
  UnknownRow,
} from "kysely";
import type { Database } from "../src/db/schema";

/** Write that another writer commits between two statements of the code under test. */
export type InterleavedWrite = () => Promise<void>;

function selectsFrom(node: RootOperationNode, table: keyof Database): boolean {
  return (
    SelectQueryNode.is(node) &&
    (node.from?.froms ?? []).some((from) => TableNode.is(from) && from.table.identifier.name === table)
  );
}

/**
 * Plugin that runs a write once, right after the first select from a table returns, before its caller goes on.
 *
 * It makes a race happen on every run: the write commits between that read of the code under test and its next
 * statement, as a concurrent writer could. The write runs on another connection, so it must not need a lock that
 * the code under test holds at that point.
 *
 * @param table - Table of the select after which the write runs.
 * @param write - Write to run, through a database without the plugin.
 * @returns The plugin, to give to `withPlugin` of the database that the code under test uses.
 */
export function writeAfterFirstSelectFrom(table: keyof Database, write: InterleavedWrite): KyselyPlugin {
  let target: QueryId | undefined;
  let written = false;

  return {
    transformQuery(args: PluginTransformQueryArgs): RootOperationNode {
      if (!written && target === undefined && selectsFrom(args.node, table)) {
        target = args.queryId;
      }

      return args.node;
    },
    async transformResult(args: PluginTransformResultArgs): Promise<QueryResult<UnknownRow>> {
      if (args.queryId === target) {
        target = undefined;
        written = true;
        await write();
      }

      return args.result;
    },
  };
}

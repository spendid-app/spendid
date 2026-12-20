import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { KyselyPlugin, PluginTransformResultArgs, QueryResult, RootOperationNode, UnknownRow } from "kysely";
import { migrateToLatest } from "../../src/db/migrator";
import { signalGroupChanges } from "../../src/services/events/group-signals";
import { UserStreams } from "../../src/services/events/user-streams";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { fixedIdSequence } from "../support/ids";
import { captureLogs, stopCapturingLogs } from "../support/logs";
import { waitUntil } from "../support/waiting";

const nextId = fixedIdSequence();

/** Makes every query fail, as a database that went away would. */
class RefusingPlugin implements KyselyPlugin {
  transformQuery(): RootOperationNode {
    throw new Error("The test refuses every query.");
  }

  transformResult(args: PluginTransformResultArgs): Promise<QueryResult<UnknownRow>> {
    return Promise.resolve(args.result);
  }
}

describe.each(DATABASE_KINDS)("group signals on %s", (kind) => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("signals the accounts that just left the group, besides its members", async () => {
    const streams = new UserStreams();
    const received: [string, number][] = [];
    const groupId = nextId();

    streams.add("former", {
      sessionId: nextId(),
      end: async () => await Promise.resolve(),
      send: async (group, seq) => {
        received.push([group, seq]);
        await Promise.resolve();
      },
    });
    signalGroupChanges(database.db, streams)(groupId, 3, ["former"]);
    await waitUntil(() => received.length > 0);

    expect(received).toEqual([[groupId, 3]]);
  });

  test("returns at once and only logs an error when the members cannot be read", async () => {
    const streams = new UserStreams();
    const logs = captureLogs("error");

    streams.add("alice", {
      sessionId: nextId(),
      send: async () => await Promise.resolve(),
      end: async () => await Promise.resolve(),
    });

    try {
      const groupId = nextId();

      signalGroupChanges(database.db.withPlugin(new RefusingPlugin()), streams)(groupId, 1);
      await waitUntil(() => logs.lines.length > 0);

      expect(logs.lines.join("\n")).toContain(`The change of the group ${groupId} could not be signalled.`);
    } finally {
      stopCapturingLogs();
    }
  });
});

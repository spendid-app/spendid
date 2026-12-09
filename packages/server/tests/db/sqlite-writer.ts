/**
 * Child process of the journal test: opens a SQLite file and writes log entries concurrently with other processes.
 *
 * Arguments: database URL, group identifier, number of writers, start time in milliseconds since the epoch. The
 * process waits for the start time so that every process writes at once, then exits with 1 if a write failed.
 */
import { openDatabase } from "../../src/db/database";
import type { Database } from "../../src/db/schema";
import { writeTransaction } from "../../src/db/transaction";
import { appendLogEntry, lockGroup } from "../../src/repositories/change-log";
import type { LogEntry } from "../../src/repositories/change-log";

const [url = "", groupId = "", writerCount = "0", startAt = "0"] = process.argv.slice(2);
const { db } = openDatabase<Database>(url);

const entry: LogEntry = {
  entity: "expense",
  entityId: "0190a5c0-0000-7000-8000-000000000101",
  op: "upsert",
  actorUserId: null,
  summary: "{}",
  createdAt: Date.now(),
};

await Bun.sleep(Math.max(0, Number(startAt) - Date.now()));

const results = await Promise.allSettled(
  Array.from({ length: Number(writerCount) }, () =>
    writeTransaction(db, async (trx) => {
      await lockGroup(trx, groupId);
      await appendLogEntry(trx, groupId, entry);
    }),
  ),
);

await db.destroy();

const failures = results.filter((result) => result.status === "rejected");

for (const failure of failures) {
  process.stderr.write(`A writer failed: ${String(failure.reason)}.\n`);
}

process.exit(failures.length === 0 ? 0 : 1);

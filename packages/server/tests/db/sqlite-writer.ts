/**
 * Child process of the journal test: opens a SQLite file and writes log entries concurrently with other processes.
 *
 * Arguments: database URL, group identifier, number of writers, start time in milliseconds since the epoch. The
 * process waits for the start time so that every process writes at once, then exits with 1 if a write failed.
 */
import { openDatabase } from "../../src/db/database";
import { appendLogEntry } from "./example-schema";
import type { ExampleSchema } from "./example-schema";

const [url = "", groupId = "", writerCount = "0", startAt = "0"] = process.argv.slice(2);
const { db } = openDatabase<ExampleSchema>(url);

await Bun.sleep(Math.max(0, Number(startAt) - Date.now()));

const results = await Promise.allSettled(
  Array.from({ length: Number(writerCount) }, () => db.transaction().execute((trx) => appendLogEntry(trx, groupId))),
);

await db.destroy();

const failures = results.filter((result) => result.status === "rejected");

for (const failure of failures) {
  process.stderr.write(`A writer failed: ${String(failure.reason)}.\n`);
}

process.exit(failures.length === 0 ? 0 : 1);

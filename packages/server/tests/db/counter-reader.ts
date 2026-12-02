/**
 * Child process of the batch tests: reads the log counter of a group through a connection of its own.
 *
 * Arguments: database URL, group identifier. It prints the counter, which holds only what was committed when it read
 * it: a transaction still open in another process stays invisible to it.
 */
import { openDatabase } from "../../src/db/database";
import type { Database } from "../../src/db/schema";

const [url = "", groupId = ""] = process.argv.slice(2);
const { db } = openDatabase<Database>(url);

try {
  const group = await db.selectFrom("groups").select("change_seq").where("id", "=", groupId).executeTakeFirstOrThrow();

  process.stdout.write(String(group.change_seq));
} finally {
  await db.destroy();
}

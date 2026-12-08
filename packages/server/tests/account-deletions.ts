import { expect } from "bun:test";
import type { Kysely } from "kysely";
import type { Database } from "../src/db/schema";
import { deleteAccountIfDue } from "../src/services/account-deletion";
import { ignoreLogAdvance } from "../src/services/log-entries";
import type { TestAccount } from "./accounts";

/**
 * Deletes an account as the deletion job does once its delay is over, in every group it belongs to.
 *
 * @param db - Migrated test database.
 * @param account - Account to delete.
 */
export async function deleteAccountNow(db: Kysely<Database>, account: TestAccount): Promise<void> {
  const now = Date.now();

  await db.updateTable("users").set({ deletion_requested_at: now }).where("id", "=", account.userId).execute();
  expect(
    await deleteAccountIfDue(
      {
        db,
        files: { remove: async () => await Promise.resolve() },
        onGroupLogAdvanced: ignoreLogAdvance,
      },
      account.userId,
      now,
      now,
    ),
  ).toBe(true);
}

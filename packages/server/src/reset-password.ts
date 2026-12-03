import { openDatabase } from "./db/database";
import type { Kysely } from "kysely";
import type { Database } from "./db/schema";
import { resetPassword } from "./services/password-reset";
import { hasCurrentSchema, readCommandVars } from "./utils/command";
import { configureLogging, createLogger } from "./utils/logger";
import { readNewPassword } from "./utils/password-input";
import { readLogFormat } from "./utils/vars";

const log = createLogger("accounts");

/** What the command says when it cannot run. */
const FAILURE = "The password cannot be reset.";

/** How to call the command, from the folder of the server or in its image. */
const USAGE =
  "Give the e-mail address of the account as the only argument: bun src/reset-password.ts <e-mail address>. " +
  "The password is typed in the terminal, or read from standard input, never given as an argument.";

/**
 * Reads the e-mail address from the arguments of the command.
 *
 * @param args - Arguments after the path of the script.
 * @returns The address, or `undefined` when the arguments are not exactly one address.
 */
export function emailArgument(args: readonly string[]): string | undefined {
  const [email] = args;

  return args.length === 1 && email !== undefined && email.trim() !== "" ? email.trim() : undefined;
}

/**
 * Reads a new password, then gives it to the account of an address and revokes all its sessions, and logs the outcome.
 *
 * Neither the password nor the address is logged: only the identifier of the account and the number of sessions.
 *
 * @param db - Migrated database.
 * @param email - Address of the account.
 * @param readPassword - Reads the new password, from the terminal or standard input by default.
 * @returns Whether the password is reset.
 */
export async function resetPasswordOf(
  db: Kysely<Database>,
  email: string,
  readPassword: () => Promise<string> = readNewPassword,
): Promise<boolean> {
  try {
    const { userId, revokedSessions } = await resetPassword(db, email, await readPassword());

    log.info("The password of the account is reset and all its sessions are revoked.", {
      userId,
      revokedSessions,
    });

    return true;
  } catch (error) {
    log.error(FAILURE, error);

    return false;
  }
}

if (import.meta.main) {
  const vars = readCommandVars(log, FAILURE);

  configureLogging(vars.LOG_LEVEL, undefined, readLogFormat());

  const email = emailArgument(process.argv.slice(2));

  if (email === undefined) {
    log.error(FAILURE, new Error(USAGE));
    process.exit(1);
  }

  const database = openDatabase<Database>(vars.DATABASE_URL, { postgresPoolSize: vars.POSTGRES_POOL_SIZE });
  const done = (await hasCurrentSchema(database, log, FAILURE)) && (await resetPasswordOf(database.db, email));

  await database.db.destroy();
  process.exit(done ? 0 : 1);
}

import { openDatabase } from "./db/database";
import type { OpenDatabase } from "./db/database";
import { checkMigrationsApplied } from "./db/migrator";
import type { Database } from "./db/schema";
import type { PaymentMethodStore } from "./models/payment-methods";
import { reencryptPaymentMethods } from "./services/payment-method-reencryption";
import type { UnreadableStoredValue } from "./services/payment-method-reencryption";
import { configureLogging, createLogger } from "./utils/logger";
import { UnknownKeyVersionError } from "./utils/payment-method-cipher";
import { DEFAULT_LOG_LEVEL, paymentMethodKeyRing, readLogFormat, readVars } from "./utils/vars";
import type { Vars } from "./utils/vars";

const log = createLogger("db");

/** Says why a value cannot be read and what to check, without anything of the value. */
function unreadableMessage({ id, keyVersion, error }: UnreadableStoredValue, currentVersion: number): string {
  if (error instanceof UnknownKeyVersionError) {
    return (
      `The payment method ${id} cannot be read: no secret is given for its key version ${keyVersion}. ` +
      "SECRET_KEY_PREVIOUS holds the secret of the version before SECRET_KEY_VERSION."
    );
  }

  if (keyVersion === currentVersion) {
    return (
      `The payment method ${id} does not decrypt with SECRET_KEY, the secret of its key version ${keyVersion}: if ` +
      "SECRET_KEY changed, raise SECRET_KEY_VERSION and give the former secret in SECRET_KEY_PREVIOUS; otherwise the " +
      "value was altered."
    );
  }

  return (
    `The payment method ${id} does not decrypt with the secret of its key version ${keyVersion}: ` +
    "SECRET_KEY_PREVIOUS is not that secret, or the value was altered."
  );
}

/**
 * Re-encrypts with the current key every payment method of an older key version, and logs the outcome.
 *
 * @param store - Database and keys of the payment methods, from `SECRET_KEY`, `SECRET_KEY_VERSION` and
 *   `SECRET_KEY_PREVIOUS`.
 * @returns Whether every payment method is now encrypted with the current key and can be read.
 */
export async function reencryptToCurrentKey(store: PaymentMethodStore): Promise<boolean> {
  try {
    const { count, unreadable } = await reencryptPaymentMethods(store);
    const outcome = {
      count,
      keyVersion: store.keys.currentVersion,
    };

    for (const value of unreadable) {
      log.error(unreadableMessage(value, store.keys.currentVersion), value.error);
    }

    if (unreadable.length > 0) {
      log.warning(
        `${unreadable.length} payment method(s) cannot be read and are left as they are, ${count} re-encrypted.`,
      );

      return false;
    }

    log.info("The payment methods of older key versions are re-encrypted with the current key.", outcome);

    return true;
  } catch (error) {
    log.error("The re-encryption of the payment methods failed.", error);

    return false;
  }
}

/**
 * Tells whether the database has the schema of the code, and logs why when it has not.
 *
 * The command never migrates: a database that is behind is left to the server, which migrates it at startup.
 */
async function hasCurrentSchema(database: OpenDatabase<Database>): Promise<boolean> {
  try {
    await checkMigrationsApplied(database);

    return true;
  } catch (error) {
    log.error("The payment methods cannot be re-encrypted.", error);

    return false;
  }
}

function readVarsOrExit(): Vars {
  try {
    return readVars();
  } catch (error) {
    configureLogging(DEFAULT_LOG_LEVEL, undefined, readLogFormat());
    log.error("The payment methods cannot be re-encrypted.", error);

    return process.exit(1);
  }
}

if (import.meta.main) {
  const vars = readVarsOrExit();

  configureLogging(vars.LOG_LEVEL, undefined, readLogFormat());

  const database = openDatabase<Database>(vars.DATABASE_URL, { postgresPoolSize: vars.POSTGRES_POOL_SIZE });
  const done =
    (await hasCurrentSchema(database)) &&
    (await reencryptToCurrentKey({
      db: database.db,
      keys: paymentMethodKeyRing(vars),
    }));

  await database.db.destroy();
  process.exit(done ? 0 : 1);
}

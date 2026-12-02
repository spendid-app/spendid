import { openDatabase } from "./db/database";
import type { Database } from "./db/schema";
import type { PaymentMethodStore } from "./models/payment-methods";
import { reencryptPaymentMethods } from "./services/payment-method-reencryption";
import { configureLogging, createLogger } from "./utils/logger";
import { DEFAULT_LOG_LEVEL, paymentMethodKeyRing, readLogFormat, readVars } from "./utils/vars";
import type { Vars } from "./utils/vars";

const log = createLogger("db");

/**
 * Re-encrypts with the current key every payment method of an older key version, and logs the outcome.
 *
 * @param store - Database and keys of the payment methods, from `SECRET_KEY`, `SECRET_KEY_VERSION` and
 *   `SECRET_KEY_PREVIOUS`.
 * @returns Whether every payment method is now encrypted with the current key.
 */
export async function reencryptToCurrentKey(store: PaymentMethodStore): Promise<boolean> {
  try {
    const count = await reencryptPaymentMethods(store);

    log.info("The payment methods of older key versions are re-encrypted with the current key.", {
      count,
      keyVersion: store.keys.currentVersion,
    });

    return true;
  } catch (error) {
    log.error(
      "The payment methods cannot all be re-encrypted; SECRET_KEY_PREVIOUS must hold the secret of their version.",
      error,
    );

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

  const { db } = openDatabase<Database>(vars.DATABASE_URL, { postgresPoolSize: vars.POSTGRES_POOL_SIZE });
  const done = await reencryptToCurrentKey({
    db,
    keys: paymentMethodKeyRing(vars),
  });

  await db.destroy();
  process.exit(done ? 0 : 1);
}

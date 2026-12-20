import type { PaymentMethodStore } from "../models/payment-methods";
import { reencryptPaymentMethods } from "../services/payment-methods/payment-method-reencryption";
import type { UnreadableStoredValue } from "../services/payment-methods/payment-method-reencryption";
import { configureCommandLogging, readCommandVars, runDatabaseCommand } from "../utils/command";
import { createLogger } from "../utils/logger";
import { paymentMethodKeyRing } from "../utils/vars";

const log = createLogger("db");

/** What the command says when it cannot run. */
const FAILURE = "The payment methods cannot be re-encrypted.";

/** Says why a value cannot be read and what to check, without anything of the value. */
function unreadableMessage({ id, keyVersion, reason }: UnreadableStoredValue, currentVersion: number): string {
  if (reason === "unknown-key") {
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
    const outcome = { count, keyVersion: store.keys.currentVersion };

    for (const value of unreadable) {
      log.error(unreadableMessage(value, store.keys.currentVersion), value.reason);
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

if (import.meta.main) {
  const vars = readCommandVars(log, FAILURE);

  configureCommandLogging(vars);
  await runDatabaseCommand(
    vars,
    log,
    FAILURE,
    async (db) => await reencryptToCurrentKey({ db, keys: paymentMethodKeyRing(vars) }),
  );
}

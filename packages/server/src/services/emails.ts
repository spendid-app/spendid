import type { Mailer } from "../mail/mailer";
import { translate } from "../utils/i18n";
import { createLogger } from "../utils/logger";

const log = createLogger("mail");

/** Account an e-mail is sent to. */
export type EmailRecipient = {
  readonly email: string;
  /** Display name, used in the greeting. */
  readonly name: string;
  /** BCP 47 tag of the language of the account, such as `en-US`. */
  readonly locale: string;
};

type EmailKind = "verification" | "passwordReset";

async function sendEmail(mailer: Mailer, kind: EmailKind, recipient: EmailRecipient, url: string): Promise<void> {
  const parameters = {
    name: recipient.name,
    url,
  };

  await mailer.send({
    to: recipient.email,
    subject: translate(recipient.locale, `emails.${kind}.subject`, parameters),
    text: translate(recipient.locale, `emails.${kind}.body`, parameters),
  });
  log.debug("An e-mail was sent.", { kind });
}

/**
 * Sends the link that confirms the e-mail address of a new account, in the language of the account.
 *
 * @param mailer - Sends the e-mail.
 * @param recipient - Account to confirm.
 * @param url - Link that confirms the address.
 * @throws {Error} The e-mail could not be sent.
 */
export async function sendVerificationEmail(mailer: Mailer, recipient: EmailRecipient, url: string): Promise<void> {
  await sendEmail(mailer, "verification", recipient, url);
}

/**
 * Sends the link that sets a new password, in the language of the account.
 *
 * @param mailer - Sends the e-mail.
 * @param recipient - Account whose password is reset.
 * @param url - Link to the page that sets the new password.
 * @throws {Error} The e-mail could not be sent.
 */
export async function sendPasswordResetEmail(mailer: Mailer, recipient: EmailRecipient, url: string): Promise<void> {
  await sendEmail(mailer, "passwordReset", recipient, url);
}

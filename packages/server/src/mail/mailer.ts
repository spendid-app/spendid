import { createTransport } from "nodemailer";

/** Plain-text e-mail to one recipient. */
export type MailMessage = {
  /** Address of the recipient. */
  readonly to: string;
  readonly subject: string;
  readonly text: string;
};

/** Sends e-mails. */
export type Mailer = {
  /**
   * Sends one e-mail.
   *
   * @param message - E-mail to send.
   * @throws {Error} The server refused the e-mail or could not be reached.
   */
  readonly send: (message: MailMessage) => Promise<void>;
};

/** SMTP server to send through, from `SMTP_URL` and `SMTP_FROM`. */
export type SmtpSettings = {
  /** `smtp://user:password@host:port` (STARTTLS when the server offers it) or `smtps://…` (TLS from the start). */
  readonly url: string;
  /** Sender address, as `spendid <noreply@example.com>` or a bare address. */
  readonly from: string;
};

/**
 * Creates the mailer that sends through an SMTP server.
 *
 * It opens a connection for each e-mail, so it holds nothing open between two of them.
 *
 * @param settings - SMTP server and sender.
 * @returns The mailer.
 */
export function createSmtpMailer(settings: SmtpSettings): Mailer {
  const transport = createTransport(settings.url, { from: settings.from });

  return {
    send: async function sendMail(message: MailMessage): Promise<void> {
      await transport.sendMail(message);
    },
  };
}

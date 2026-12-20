import { describe, expect, test } from "bun:test";
import enUS from "../../src/locales/en-US.json";
import { sendPasswordResetEmail, sendVerificationEmail } from "../../src/services/accounts/emails";
import { recordingMailer } from "../support/accounts";

const RECIPIENT = { email: "alice@example.org", name: "Alice", locale: "en-US" };

const URL = "https://spendid.example.com/auth/verify-email?token=abc";

describe("e-mail service", () => {
  test("sends the verification link without the display name, which anyone can choose for any address", async () => {
    const mailer = recordingMailer();

    await sendVerificationEmail(mailer, RECIPIENT, URL);

    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({ to: RECIPIENT.email, subject: enUS.emails.verification.subject });
    expect(mailer.sent[0]?.text).toStartWith("Hello,");
    expect(mailer.sent[0]?.text).not.toContain(RECIPIENT.name);
    expect(mailer.sent[0]?.text).toContain(URL);
  });

  test("sends the password reset link without the display name, in English when the language has no translation", async () => {
    const mailer = recordingMailer();

    await sendPasswordResetEmail(mailer, { ...RECIPIENT, locale: "de-DE" }, URL);

    expect(mailer.sent[0]).toMatchObject({ to: RECIPIENT.email, subject: enUS.emails.passwordReset.subject });
    expect(mailer.sent[0]?.text).toStartWith("Hello,");
    expect(mailer.sent[0]?.text).not.toContain(RECIPIENT.name);
    expect(mailer.sent[0]?.text).toContain(URL);
  });
});

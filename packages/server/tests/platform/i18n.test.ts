import { describe, expect, test } from "bun:test";
import enUS from "../../src/locales/en-US.json";
import { SOURCE_LOCALE, translate } from "../../src/utils/i18n";

const PARAMETERS = { name: "Alice", url: "https://spendid.example.com/auth/verify-email?token=abc" };

describe("translate", () => {
  test("reads an English text by its dotted key", () => {
    expect(translate(SOURCE_LOCALE, "emails.verification.subject")).toBe(enUS.emails.verification.subject);
  });

  test("fills the placeholders with their values", () => {
    expect(translate(SOURCE_LOCALE, "exports.csv.paidBy", PARAMETERS)).toBe("Paid by Alice");
    expect(translate(SOURCE_LOCALE, "emails.verification.body", PARAMETERS)).toContain(PARAMETERS.url);
    expect(translate(SOURCE_LOCALE, "emails.verification.body", PARAMETERS)).not.toContain("{url}");
  });

  test("falls back to English for a locale without translations", () => {
    expect(translate("de-DE", "emails.passwordReset.body", PARAMETERS)).toBe(
      translate(SOURCE_LOCALE, "emails.passwordReset.body", PARAMETERS),
    );
  });

  test("leaves a placeholder without a value, and never reads a value for placeholders", () => {
    expect(translate(SOURCE_LOCALE, "exports.csv.paidBy")).toBe("Paid by {name}");
    expect(translate(SOURCE_LOCALE, "exports.csv.paidBy", { name: "{url}", url: PARAMETERS.url })).toBe(
      "Paid by {url}",
    );
  });
});

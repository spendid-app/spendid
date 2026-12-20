import { describe, expect, test } from "bun:test";
import { PAYMENT_METHOD_LABEL_LENGTH, PAYMENT_METHOD_VALUE_MAX_LENGTH } from "@spendid/shared";
import type { PaymentMethodKind } from "@spendid/shared";
import { paymentMethodInputSchema } from "../../src/models/payment-methods";
import { ApiError } from "../../src/utils/errors";
import { sealPaymentValue } from "../../src/services/payment-methods/payment-method-vault";
import { createPaymentMethodKeyRing } from "../../src/payment-methods/payment-method-cipher";
import { maskPaymentValue } from "../../src/models/payment-method-values";

/** Value typed by an account and the form it is stored in. */
type NormalizationCase = readonly [kind: PaymentMethodKind, typed: string, stored: string];

/** Value that the rule of its kind refuses, and why. */
type RefusalCase = readonly [kind: PaymentMethodKind, value: string, reason: string];

/** Normalized value and what its owner sees of it. */
type MaskCase = readonly [kind: PaymentMethodKind, value: string, masked: string];

function parseInput(
  kind: PaymentMethodKind,
  value: string,
  label = "Main",
): ReturnType<typeof paymentMethodInputSchema.safeParse> {
  return paymentMethodInputSchema.safeParse({ kind, label, value });
}

function issueMessages(kind: PaymentMethodKind, value: string): string[] {
  return parseInput(kind, value).error?.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`) ?? [];
}

const HOLDER = { id: "0190a5c0-0000-7000-8000-000000000001", userId: "0190a5c0-0000-7000-8000-000000000002" };

const keys = createPaymentMethodKeyRing({ version: 1, secret: "secret-of-the-payment-method-values-test-0123456789" });

function normalized(kind: PaymentMethodKind, value: string): string {
  return sealPaymentValue(keys, HOLDER, kind, value).normalized;
}

/** What the vault refuses a value with. */
function refusalError(kind: PaymentMethodKind, value: string): unknown {
  try {
    sealPaymentValue(keys, HOLDER, kind, value);

    return undefined;
  } catch (error) {
    return error;
  }
}

/** What the vault refuses a value with, as the error message of the request. */
function refusal(kind: PaymentMethodKind, value: string): string[] {
  const error = refusalError(kind, value);

  return error instanceof Error ? [error.message] : [];
}

describe("payment method values", () => {
  const accepted: readonly NormalizationCase[] = [
    ["iban", "FR14 2004 1010 0505 0001 3M02 606", "FR1420041010050500013M02606"],
    ["iban", "gb82 west 1234 5698 7654 32", "GB82WEST12345698765432"],
    ["iban", "DE89370400440532013000", "DE89370400440532013000"],
    ["phone", "+33 6 12 34 56 78", "+33612345678"],
    ["phone", "+14155552671", "+14155552671"],
    ["paypal", " jane.doe@example.org ", "jane.doe@example.org"],
    ["paypal", "JaneDoe42", "JaneDoe42"],
    ["link", "https://paypal.me/janedoe", "https://paypal.me/janedoe"],
    ["link", " https://pay.example.org/u/jane?ref=spendid ", "https://pay.example.org/u/jane?ref=spendid"],
    // Written forms that the URL parser reads as another text: what is stored is what was checked.
    ["link", "https:evil.example", "https://evil.example/"],
    ["link", "https://evil.example\\@paypal.me/jane", "https://evil.example/@paypal.me/jane"],
    ["link", "https:\\\\pay.example.org\\jane", "https://pay.example.org/jane"],
    ["link", "https://pay.exam\nple.org/u/jane", "https://pay.example.org/u/jane"],
    ["link", "https://pay.example.org/u/\r\n\tjane", "https://pay.example.org/u/jane"],
    ["link", "https:///pay.example.org/jane", "https://pay.example.org/jane"],
    ["link", "HTTPS://Pay.Example.ORG/Jane Doe", "https://pay.example.org/Jane%20Doe"],
  ];

  test.each(accepted)("accepts a valid %s and stores it normalized: %s", (kind, typed, stored) => {
    expect(normalized(kind, typed)).toBe(stored);
  });

  const refused: readonly RefusalCase[] = [
    ["iban", "GB83WEST12345698765432", "wrong check digits"],
    ["iban", "FR1420041010050500013M02607", "wrong account after valid-looking check digits"],
    ["iban", "GB82WEST1234", "too short"],
    ["iban", "1282WEST12345698765432", "no country code"],
    ["phone", "0612345678", "no plus sign"],
    ["phone", "+0612345678", "country code starting with zero"],
    ["phone", "+1234567890123456", "more than 15 digits"],
    ["phone", "+33 6 12 AB 56 78", "letters"],
    ["paypal", "jane doe", "a space in a name"],
    ["paypal", "jane_doe", "an underscore in a name"],
    ["paypal", "JaneDoeWithAVeryLongName", "a name longer than 20 characters"],
    ["paypal", "jane@", "an incomplete e-mail address"],
    ["link", "http://paypal.me/janedoe", "http instead of https"],
    ["link", "https://paypal.me@evil.example.net/janedoe", "a user name hiding the host"],
    ["link", "https://%40@evil.example.net/janedoe", "an encoded user name"],
    ["link", "https://jane:secret@pay.example.org", "credentials"],
    ["link", "ftp://pay.example.org/jane", "another scheme"],
    ["link", "javascript:alert(1)", "a script"],
    ["link", "paypal.me/janedoe", "no scheme"],
  ];

  test.each(refused)("refuses a %s %s (%s), on the value, without repeating it", (kind, value) => {
    const messages = refusal(kind, value);

    expect(messages).toHaveLength(1);
    expect(messages[0]).toStartWith("The request is invalid (body.value: ");
    expect(messages.join(" ")).not.toContain(value);
  });

  test("says what it checks of an IBAN: its format and its check digits, no country nor length of a country", () => {
    const error = refusalError("iban", "GB83WEST12345698765432");

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: "invalid_request" });
    expect(refusal("iban", "GB83WEST12345698765432")).toEqual([
      "The request is invalid (body.value: The IBAN must be two letters, two check digits and 11 to 30 letters or " +
        "digits, and pass its check.).",
    ]);
  });

  test("refuses a link that is longer than the longest one once written as it is stored", () => {
    const value = `https://pay.example.org/${"é".repeat(PAYMENT_METHOD_VALUE_MAX_LENGTH / 4)}`;

    expect(refusal("link", value)).toEqual([
      "The request is invalid (body.value: The link must be an https:// address without a user name or password, of at " +
        `most ${PAYMENT_METHOD_VALUE_MAX_LENGTH} characters.).`,
    ]);
  });

  test("refuses a value longer than the longest link before checking its kind", () => {
    const value = `https://pay.example.org/${"a".repeat(PAYMENT_METHOD_VALUE_MAX_LENGTH)}`;

    expect(issueMessages("link", value)).toEqual([
      `value: The value must have at most ${PAYMENT_METHOD_VALUE_MAX_LENGTH} characters.`,
    ]);
  });

  test("checks only the kind when the kind is unknown", () => {
    const result = paymentMethodInputSchema.safeParse({ kind: "bitcoin", label: "Wallet", value: "bc1q" });

    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual(["kind"]);
  });

  test("trims the label and refuses an empty one or one too long", () => {
    expect(parseInput("phone", "+33612345678", "  Mobile  ").data?.label).toBe("Mobile");
    expect(parseInput("phone", "+33612345678", "   ").success).toBe(false);
    expect(parseInput("phone", "+33612345678", "x".repeat(PAYMENT_METHOD_LABEL_LENGTH.max + 1)).success).toBe(false);
  });
});

describe("payment method masks", () => {
  const masks: readonly MaskCase[] = [
    ["iban", "FR1420041010050500013M02606", "FR ••• 2606"],
    ["phone", "+33612345678", "••• 78"],
    ["paypal", "jane.doe@example.org", "j•••@example.org"],
    ["paypal", "JaneDoe42", "J•••"],
    ["link", "https://paypal.me/janedoe", "paypal.me/•••"],
    ["link", "https://pay.example.org/?to=jane", "pay.example.org/•••"],
    // A value no longer than what its mask would show of it shows nothing.
    ["phone", "+12", "•••"],
    ["phone", "+123", "••• 23"],
    ["paypal", "J", "•••"],
    ["paypal", "j@example.org", "•••@example.org"],
    ["paypal", "jo", "j•••"],
    ["link", "https://jane.pay.example.org/", "•••"],
    ["link", "https://pay.example.org:8443/", "•••"],
  ];

  test.each(masks)("masks a %s for its owner: %s", (kind, value, masked) => {
    expect(maskPaymentValue(kind, value)).toBe(masked);
    expect(maskPaymentValue(kind, value)).not.toContain(value);
  });
});

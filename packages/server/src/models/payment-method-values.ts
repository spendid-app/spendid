import { z } from "@hono/zod-openapi";
import { PAYMENT_METHOD_VALUE_MAX_LENGTH } from "@spendid/shared";
import type { PaymentMethodKind } from "@spendid/shared";

/** Country code, check digits, then 11 to 30 letters or digits of the account: 15 to 34 characters. */
const IBAN_PATTERN = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/;

/** Characters moved from the front to the back of an IBAN before its check: the country code and check digits. */
const IBAN_HEAD_LENGTH = 4;

const IBAN_CHECK_MODULUS = 97n;

/** Remainder of a valid IBAN, read as a number with each letter replaced by 10 to 35. */
const IBAN_CHECK_REMAINDER = 1n;

const IBAN_LETTER = /[A-Z]/g;

/** Radix in which the letters of an IBAN are the numbers 10 to 35. */
const ALPHANUMERIC_RADIX = 36;

/** E.164 number: a plus sign, then 2 to 15 digits, the first not zero. */
const E164_PATTERN = /^\+[1-9][0-9]{1,14}$/;

/** PayPal.me name: 1 to 20 letters or digits. */
const PAYPAL_NAME_PATTERN = /^[A-Za-z0-9]{1,20}$/;

const HTTPS_PROTOCOL = "https:";

const WHITESPACE = /\s/g;

const emailSchema = z.email();

/** What stands for the hidden part of a masked value. */
const HIDDEN = "•••";

/** Characters of an IBAN shown at each end: the country code first, the end of the account last. */
const IBAN_SHOWN_HEAD = 2;
const IBAN_SHOWN_TAIL = 4;

/** Last digits of a phone number shown. */
const PHONE_SHOWN_TAIL = 2;

/** First characters of a PayPal account shown, before the domain of an e-mail address. */
const PAYPAL_SHOWN_HEAD = 1;

const EMAIL_SEPARATOR = "@";

/** What starts an E.164 number, before its digits. */
const E164_PREFIX = "+";

function maskIban(iban: string): string {
  return `${iban.slice(0, IBAN_SHOWN_HEAD)} ${HIDDEN} ${iban.slice(-IBAN_SHOWN_TAIL)}`;
}

function maskPhone(phone: string): string {
  const digits = phone.replace(E164_PREFIX, "");

  return digits.length > PHONE_SHOWN_TAIL ? `${HIDDEN} ${digits.slice(-PHONE_SHOWN_TAIL)}` : HIDDEN;
}

/** Shows the start of the name of a PayPal account, unless that is all of it, and the domain of an e-mail address. */
function maskPaypal(account: string): string {
  const separator = account.lastIndexOf(EMAIL_SEPARATOR);
  const name = separator === -1 ? account : account.slice(0, separator);
  const domain = separator === -1 ? "" : account.slice(separator);
  const head = name.length > PAYPAL_SHOWN_HEAD ? name.slice(0, PAYPAL_SHOWN_HEAD) : "";

  return `${head}${HIDDEN}${domain}`;
}

/**
 * Shows the host of a link, which its owner recognizes, and hides the rest, which usually names the account.
 *
 * A link that is its host alone shows nothing: its host would be the whole link.
 */
function maskLink(link: string): string {
  const url = URL.parse(link);

  if (url === null || (url.pathname === "/" && url.search === "" && url.hash === "")) {
    return HIDDEN;
  }

  return `${url.host}/${HIDDEN}`;
}

/** How the value of one kind of payment method is written down and checked. */
type ValueRule = {
  /** Writes the value in the form it is stored in, such as an IBAN without spaces. */
  readonly normalize: (value: string) => string;
  /** Checks a normalized value. */
  readonly isValid: (normalized: string) => boolean;
  /** Message of the validation error, which never repeats the value. */
  readonly problem: string;
  /** Shows enough of a normalized value for its owner to recognize it, never all of it. */
  readonly mask: (normalized: string) => string;
};

function withoutWhitespace(value: string): string {
  return value.replaceAll(WHITESPACE, "");
}

function compactUpperCase(value: string): string {
  return withoutWhitespace(value).toUpperCase();
}

function trimmed(value: string): string {
  return value.trim();
}

/**
 * Writes a link as the URL parser reads it, so that the link stored and answered is the one that was checked.
 *
 * The parser accepts forms that read as another text, such as `https:host`, backslashes or a line break in the host.
 * A text that it cannot read is only trimmed, and then refused.
 */
function asParsedLink(link: string): string {
  return URL.parse(trimmed(link))?.href ?? trimmed(link);
}

function letterAsNumber(letter: string): string {
  return Number.parseInt(letter, ALPHANUMERIC_RADIX).toString();
}

/** Reads the IBAN, country code and check digits moved to the end, as a number whose letters are 10 to 35. */
function ibanRemainder(iban: string): bigint {
  const rearranged = `${iban.slice(IBAN_HEAD_LENGTH)}${iban.slice(0, IBAN_HEAD_LENGTH)}`;

  return BigInt(rearranged.replaceAll(IBAN_LETTER, letterAsNumber)) % IBAN_CHECK_MODULUS;
}

function isIban(iban: string): boolean {
  return IBAN_PATTERN.test(iban) && ibanRemainder(iban) === IBAN_CHECK_REMAINDER;
}

function isE164Phone(phone: string): boolean {
  return E164_PATTERN.test(phone);
}

function isPaypalAccount(account: string): boolean {
  return PAYPAL_NAME_PATTERN.test(account) || emailSchema.safeParse(account).success;
}

/**
 * An https link whose host is the one shown: credentials before the host could hide another one.
 *
 * The length is checked again, since a link written as parsed may be longer than the one typed.
 */
function isHttpsLink(link: string): boolean {
  const url = URL.parse(link);

  return (
    url !== null &&
    url.protocol === HTTPS_PROTOCOL &&
    url.hostname !== "" &&
    url.username === "" &&
    url.password === "" &&
    link.length <= PAYMENT_METHOD_VALUE_MAX_LENGTH
  );
}

const VALUE_RULES: Readonly<Record<PaymentMethodKind, ValueRule>> = {
  iban: {
    normalize: compactUpperCase,
    isValid: isIban,
    problem: "The IBAN must be two letters, two check digits and 11 to 30 letters or digits, and pass its check.",
    mask: maskIban,
  },
  phone: {
    normalize: withoutWhitespace,
    isValid: isE164Phone,
    problem: "The phone number must be in the E.164 format: a plus sign and up to 15 digits.",
    mask: maskPhone,
  },
  paypal: {
    normalize: trimmed,
    isValid: isPaypalAccount,
    problem: "The PayPal account must be an e-mail address or a PayPal.me name of up to 20 letters or digits.",
    mask: maskPaypal,
  },
  link: {
    normalize: asParsedLink,
    isValid: isHttpsLink,
    problem:
      "The link must be an https:// address without a user name or password, of at most " +
      `${PAYMENT_METHOD_VALUE_MAX_LENGTH} characters.`,
    mask: maskLink,
  },
};

/**
 * Writes the value of a payment method in the form it is stored in.
 *
 * An IBAN loses its spaces and is written in capitals, a phone number loses its spaces, a link is written as the URL
 * parser reads it, a PayPal account is trimmed.
 *
 * @param kind - Kind of the payment method.
 * @param value - Value as the account typed it.
 * @returns The normalized value.
 */
export function normalizePaymentValue(kind: PaymentMethodKind, value: string): string {
  return VALUE_RULES[kind].normalize(value);
}

/**
 * Checks the normalized value of a payment method against the rule of its kind.
 *
 * An IBAN needs its mod 97 check, a phone number the E.164 format, a PayPal account an e-mail address or a PayPal.me
 * name, a link the https scheme; a link's host is neither resolved nor contacted.
 *
 * @param kind - Kind of the payment method.
 * @param normalized - Value written by {@link normalizePaymentValue}.
 * @returns The message of the error, which never repeats the value, or `undefined` for a valid value.
 */
export function paymentValueProblem(kind: PaymentMethodKind, normalized: string): string | undefined {
  const rule = VALUE_RULES[kind];

  return rule.isValid(normalized) ? undefined : rule.problem;
}

/** Masked value of a payment method whose value cannot be read: nothing of it is shown. */
export const UNREADABLE_MASKED_VALUE = HIDDEN;

/**
 * Masks the value of a payment method for the list of its owner, so that a glance at a screen reveals none of it.
 *
 * An IBAN keeps its country code and its last four characters, a phone number its last two digits, a PayPal account
 * its first character and the domain of an e-mail address, a link its host. A part no longer than what would be shown
 * of it shows nothing: a phone number of two digits, a PayPal name of one character, a link without a path or query.
 *
 * @param kind - Kind of the payment method.
 * @param value - Normalized value in clear.
 * @returns The masked value.
 */
export function maskPaymentValue(kind: PaymentMethodKind, value: string): string {
  return VALUE_RULES[kind].mask(value);
}

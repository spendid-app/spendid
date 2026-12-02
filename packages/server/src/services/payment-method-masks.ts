import type { PaymentMethodKind } from "@spendid/shared";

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

/** Masked value of a payment method whose value cannot be read: nothing of it is shown. */
export const UNREADABLE_MASKED_VALUE = HIDDEN;

const MASKS: Readonly<Record<PaymentMethodKind, (value: string) => string>> = {
  iban: maskIban,
  phone: maskPhone,
  paypal: maskPaypal,
  link: maskLink,
};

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
  return MASKS[kind](value);
}

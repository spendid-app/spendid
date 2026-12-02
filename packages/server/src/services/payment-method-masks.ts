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

function maskIban(iban: string): string {
  return `${iban.slice(0, IBAN_SHOWN_HEAD)} ${HIDDEN} ${iban.slice(-IBAN_SHOWN_TAIL)}`;
}

function maskPhone(phone: string): string {
  return `${HIDDEN} ${phone.slice(-PHONE_SHOWN_TAIL)}`;
}

function maskPaypal(account: string): string {
  const separator = account.lastIndexOf(EMAIL_SEPARATOR);
  const domain = separator === -1 ? "" : account.slice(separator);

  return `${account.slice(0, PAYPAL_SHOWN_HEAD)}${HIDDEN}${domain}`;
}

/** Shows the host of a link, which its owner recognizes, and hides its path, which usually names the account. */
function maskLink(link: string): string {
  return `${URL.parse(link)?.host ?? ""}/${HIDDEN}`;
}

/**
 * Masked value of a payment method whose value cannot be read.
 *
 * No mask of a readable value is the hidden part alone: each shows something of the value next to it.
 */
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
 * its first character and the domain of an e-mail address, a link its host.
 *
 * @param kind - Kind of the payment method.
 * @param value - Normalized value in clear.
 * @returns The masked value.
 */
export function maskPaymentValue(kind: PaymentMethodKind, value: string): string {
  return MASKS[kind](value);
}

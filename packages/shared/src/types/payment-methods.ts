/** Kinds of payment method an account can share with the members who owe it money. */
export const PAYMENT_METHOD_KINDS = ["iban", "phone", "paypal", "link"] as const;

/** Kind of a payment method, one of {@link PAYMENT_METHOD_KINDS}. */
export type PaymentMethodKind = (typeof PAYMENT_METHOD_KINDS)[number];

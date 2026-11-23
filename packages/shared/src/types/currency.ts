declare const currencyCodeBrand: unique symbol;

/**
 * ISO 4217 currency code of a group, three uppercase letters.
 *
 * Nominal type: a plain `string` is not a `CurrencyCode` until it has been validated against
 * {@link CURRENCY_CODE_PATTERN}.
 */
export type CurrencyCode = string & { readonly [currencyCodeBrand]: true };

/** Format of a {@link CurrencyCode}: three uppercase letters. */
export const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;

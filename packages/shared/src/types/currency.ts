declare const currencyCodeBrand: unique symbol;

/**
 * ISO 4217 currency code of a group, three uppercase letters (`CurrencyCode` in `docs/dev/plan/openapi.yaml`).
 *
 * Nominal type: a plain `string` is not a `CurrencyCode` until it has been validated against
 * {@link CURRENCY_CODE_PATTERN}.
 */
export type CurrencyCode = string & { readonly [currencyCodeBrand]: true };

/** Format of a {@link CurrencyCode} (`CurrencyCode.pattern` in `docs/dev/plan/openapi.yaml`). */
export const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;

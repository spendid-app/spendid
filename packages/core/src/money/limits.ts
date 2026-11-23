/**
 * Largest amount, in absolute value and in minor units, that a `Money` can hold: 10^12.
 *
 * See `docs/dev/plan/functional.md`. It stays far below `Number.MAX_SAFE_INTEGER` (2^53 − 1), so every valid amount is
 * an exact `number`.
 *
 * TODO(#18): move this constant to `@spendid/shared` once the package exports its limits, and
 * import it from there.
 */
export const MAX_AMOUNT_MINOR_UNITS = 1_000_000_000_000;

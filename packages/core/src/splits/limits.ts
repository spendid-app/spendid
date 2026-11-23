/** Inclusive range of allowed integer values. */
export type Bounds = {
  /** Smallest allowed value, inclusive. */
  readonly min: number;
  /** Largest allowed value, inclusive. */
  readonly max: number;
};

/*
 * TODO(#18): move these constants to `@spendid/shared` once the package exports its limits.
 *
 * Keep the same names there, and import them from there.
 */

/**
 * Allowed weight of a participant in the `shares` split method: an integer from 1 to 1000.
 *
 * See "Lengths and limits" in `docs/dev/plan/functional.md` and `ShareInput.weight` in `openapi.yaml`.
 */
export const SHARE_WEIGHT_BOUNDS: Bounds = Object.freeze({
  min: 1,
  max: 1000,
});

/**
 * Sum of the basis points of a `percentages` split: 10,000 basis points make 100%.
 *
 * See "Splitting" in `docs/dev/plan/functional.md`.
 */
export const PERCENTAGES_TOTAL_BASIS_POINTS = 10_000;

/**
 * Allowed percentage of a participant in the `percentages` split method, in basis points: an integer from 1 to 10,000.
 *
 * See "Lengths and limits" in `docs/dev/plan/functional.md`.
 */
export const BASIS_POINTS_BOUNDS: Bounds = Object.freeze({
  min: 1,
  max: PERCENTAGES_TOTAL_BASIS_POINTS,
});

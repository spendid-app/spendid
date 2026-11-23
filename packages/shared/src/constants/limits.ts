import type { Bounds } from "./bounds";
import { BYTES_PER_MIB } from "./units";

/**
 * Per-instance limits, in the shape served to clients by `GET /v1/server`.
 *
 * See `ServerInfo.limits` in `docs/dev/plan/openapi.yaml`.
 */
export type ServerLimits = {
  /** Maximum number of participants in a group. */
  readonly participantsPerGroup: number;
  /** Maximum number of expenses in a group. */
  readonly expensesPerGroup: number;
  /** Maximum number of photos attached to one expense. */
  readonly photosPerExpense: number;
  /** Maximum size of one photo, in bytes. */
  readonly photoBytes: number;
};

/**
 * Default values of the per-instance limits.
 *
 * See "Lengths and limits" in `docs/dev/plan/functional.md` and the `LIMIT_*` variables in
 * `docs/dev/plan/operations.md`. These are only defaults: the admin adjusts each of them with its `LIMIT_*`
 * environment variable, and the server serves the effective values through `GET /v1/server`.
 */
export const DEFAULT_SERVER_LIMITS: ServerLimits = {
  /** 100 participants per group; adjustable with `LIMIT_PARTICIPANTS`. */
  participantsPerGroup: 100,
  /** 10,000 expenses per group; adjustable with `LIMIT_EXPENSES`. */
  expensesPerGroup: 10_000,
  /** 5 photos per expense; adjustable with `LIMIT_PHOTOS_PER_EXPENSE`. */
  photosPerExpense: 5,
  /** 5 MiB per photo, in bytes; adjustable with `LIMIT_PHOTO_MB` (in MiB). */
  photoBytes: 5 * BYTES_PER_MIB,
};

/**
 * Largest profile photo, in bytes: 5 MiB.
 *
 * See the "Profile photo" rule in `docs/dev/plan/functional.md`. Unlike {@link DEFAULT_SERVER_LIMITS}.photoBytes, the
 * admin does not adjust it with `LIMIT_PHOTO_MB`: it is the same on every instance.
 */
export const AVATAR_MAX_BYTES = 5 * BYTES_PER_MIB;

/**
 * Largest amount of an expense, payer or share, in minor units of the group's currency: 10^12.
 *
 * See `MinorUnits` in `docs/dev/plan/openapi.yaml` and the `expenses.amount` CHECK in `docs/dev/plan/schema.sql`.
 */
export const MAX_AMOUNT_MINOR = 1_000_000_000_000;

/**
 * Allowed weight of a participant in the `shares` split method: integer from 1 to 1000.
 *
 * See `ShareInput.weight` in `docs/dev/plan/openapi.yaml` and "Lengths and limits" in `functional.md`.
 */
export const SHARE_WEIGHT_BOUNDS: Bounds = {
  min: 1,
  max: 1000,
};

/**
 * Sum of the basis points of a `percentages` split: 10,000 basis points make 100%.
 *
 * See `ShareInput` in `docs/dev/plan/openapi.yaml` and "Splitting" in `functional.md`.
 */
export const PERCENTAGES_TOTAL_BASIS_POINTS = 10_000;

/**
 * Allowed percentage of a participant in the `percentages` split method, in basis points: from 1 to 10,000.
 *
 * See `ShareInput.basisPoints` in `docs/dev/plan/openapi.yaml` and "Lengths and limits" in `functional.md`.
 */
export const BASIS_POINTS_BOUNDS: Bounds = {
  min: 1,
  max: PERCENTAGES_TOTAL_BASIS_POINTS,
};

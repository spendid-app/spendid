import type { Bounds } from "./bounds";
import { BYTES_PER_MIB } from "./units";

/** Per-instance limits that the admin adjusts, served to clients by `GET /v1/server` with the fixed ones. */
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
 * These are only defaults: the admin adjusts each of them with its `LIMIT_*` environment variable, and the server
 * serves the effective values through `GET /v1/server`.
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
 * Largest values the admin can give to the per-instance limits.
 *
 * The server refuses to start when a `LIMIT_*` variable exceeds its maximum. The expense maximum keeps every balance
 * below 2^63 even when each expense reaches {@link MAX_AMOUNT_MINOR}.
 */
export const SERVER_LIMIT_MAXIMUMS: ServerLimits = {
  participantsPerGroup: 1000,
  expensesPerGroup: 1_000_000,
  photosPerExpense: 20,
  photoBytes: 20 * BYTES_PER_MIB,
};

/**
 * Largest profile photo, in bytes: 5 MiB.
 *
 * Unlike {@link DEFAULT_SERVER_LIMITS}.photoBytes, the admin does not adjust it with `LIMIT_PHOTO_MB`: it is the same
 * on every instance.
 */
export const AVATAR_MAX_BYTES = 5 * BYTES_PER_MIB;

/** Most payment methods one account holds, the same on every instance. */
export const MAX_PAYMENT_METHODS_PER_ACCOUNT = 20;

/**
 * Most categories a group holds, the same on every instance.
 *
 * A `category.upsert` that would create one more is rejected, and an import that holds more is refused, so every
 * export of a group imports again. `GET /v1/server` serves it among the limits.
 */
export const MAX_CATEGORIES_PER_GROUP = 1000;

/**
 * Largest place of a category in the list of its group: the largest value of a 32-bit integer column.
 *
 * A category added at the end of the list without a place gets one more than the largest place, but never more than
 * this one.
 */
export const MAX_CATEGORY_POSITION = 2_147_483_647;

/** Largest amount of an expense, payer or share, in minor units of the group's currency: 10^12. */
export const MAX_AMOUNT_MINOR = 1_000_000_000_000;

/** Allowed weight of a participant in the `shares` split method: integer from 1 to 1000. */
export const SHARE_WEIGHT_BOUNDS: Bounds = Object.freeze({
  min: 1,
  max: 1000,
});

/** Sum of the basis points of a `percentages` split: 10,000 basis points make 100%. */
export const PERCENTAGES_TOTAL_BASIS_POINTS = 10_000;

/** Allowed percentage of a participant in the `percentages` split method, in basis points: from 1 to 10,000. */
export const BASIS_POINTS_BOUNDS: Bounds = Object.freeze({
  min: 1,
  max: PERCENTAGES_TOTAL_BASIS_POINTS,
});

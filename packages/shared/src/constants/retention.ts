/**
 * Days a tombstone (deleted expense, deleted group) stays in the database and in the log before the purge.
 *
 * The purge then raises `min_valid_seq` (`docs/dev/plan/schema.sql`, `groups.deleted_at` and `change_log`).
 */
export const TOMBSTONE_RETENTION_DAYS = 90;

/**
 * Days an applied mutation result is kept for idempotent replays.
 *
 * Beyond it, a client restarts from a snapshot (`applied_mutations` in `docs/dev/plan/schema.sql`).
 */
export const APPLIED_MUTATION_RETENTION_DAYS = 90;

/**
 * Days between an account deletion request and its purge; logging in again cancels it.
 *
 * See "Deferred account deletion" in `docs/dev/plan/data-api.md`.
 */
export const ACCOUNT_DELETION_DELAY_DAYS = 30;

/**
 * Days after which a group with no member account is deleted (`docs/dev/plan/data-api.md`, "Empty groups").
 */
export const EMPTY_GROUP_RETENTION_DAYS = 30;

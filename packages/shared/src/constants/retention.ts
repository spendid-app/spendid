/**
 * Days a tombstone (deleted expense, deleted group) stays in the database and in the log before the purge.
 *
 * The purge then raises the group's `min_valid_seq`: a client whose cursor is below it restarts from a snapshot.
 */
export const TOMBSTONE_RETENTION_DAYS = 90;

/**
 * Days an applied mutation result is kept for idempotent replays.
 *
 * Beyond it, a client restarts from a snapshot.
 */
export const APPLIED_MUTATION_RETENTION_DAYS = 90;

/** Days between an account deletion request and its purge; logging in again cancels it. */
export const ACCOUNT_DELETION_DELAY_DAYS = 30;

/** Days after which a group with no member account is deleted. */
export const EMPTY_GROUP_RETENTION_DAYS = 30;

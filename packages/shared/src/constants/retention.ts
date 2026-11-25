/**
 * Days the data of a deleted expense or group stays in the database before the purge.
 *
 * The log keeps the `delete` row of a purged expense, so a client catching up still receives the deletion.
 */
export const TOMBSTONE_RETENTION_DAYS = 90;

/** Days an applied mutation result is kept for idempotent replays. */
export const APPLIED_MUTATION_RETENTION_DAYS = 90;

/** Days between an account deletion request and its purge; logging in again cancels it. */
export const ACCOUNT_DELETION_DELAY_DAYS = 30;

/** Days after which a group with no member account is deleted. */
export const EMPTY_GROUP_RETENTION_DAYS = 30;

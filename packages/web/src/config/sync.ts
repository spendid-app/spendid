/** Name of the IndexedDB database that holds the local copy of the groups and their outboxes. */
export const LOCAL_DATABASE_NAME = "spendid";

/** Prefix of the browser lock that lets one tab at a time synchronize a group. */
export const GROUP_LOCK_PREFIX = "spendid-sync:";

/**
 * How long a synchronized group stays fresh: not at all.
 *
 * Opening a group and coming back to the window both synchronize it at once.
 */
export const GROUP_SYNC_STALE_MS = 0;

/** First segment of the key of the query that synchronizes a group. */
export const GROUP_SYNC_KEY = "groupSync";

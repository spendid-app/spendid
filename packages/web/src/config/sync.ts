import { REQUEST_TIMEOUT_MS } from "./api";

/** Name of the IndexedDB database that holds the local copy of the groups and their outboxes. */
export const LOCAL_DATABASE_NAME = "spendid";

/**
 * Version of what the local copy of a group holds, stored with each copy.
 *
 * A copy written under another version is loaded again from the snapshot, and its outbox is kept. Raise it by one in any
 * change after which this client keeps more, or something else, of what the server sends: a new field, entity kind,
 * split method or enum value, or another way to store one. The generated schema of the older client left the field out,
 * and the catch-up takes the revision of what it stored for current: the field would never come. A change of the tables
 * or of their indexes is a version of the Dexie schema instead (`LocalDatabase`).
 */
export const COPY_VERSION = 1;

/** Prefix of the browser lock that lets one tab at a time synchronize a group. */
export const GROUP_LOCK_PREFIX = "spendid-sync:";

/** Name of the browser lock that keeps a tab from opening a session while another one synchronizes a group. */
export const SESSION_LOCK_NAME = "spendid-session";

/**
 * How long a tab waits at most for that lock, in milliseconds.
 *
 * It outlasts a request: a tab whose server no longer answers releases the lock before the one that waits gives up. A
 * synchronization that the server asks to wait gives the lock back meanwhile, however long that is.
 */
export const SESSION_LOCK_TIMEOUT_MS = REQUEST_TIMEOUT_MS + 5000;

/**
 * Rows that a page of the snapshot or of the changes of a group holds at most.
 *
 * A slow mobile network has to carry a page within {@link REQUEST_TIMEOUT_MS}: one that does not arrive is asked again,
 * the same. 100 expenses shared between 5 participants weigh about 80 KiB, which takes 34 kbit/s.
 */
export const SYNC_PAGE_ROWS = 100;

/**
 * How long a synchronized group stays fresh: not at all.
 *
 * Opening a group and coming back to the window both synchronize it at once.
 */
export const GROUP_SYNC_STALE_MS = 0;

/** First segment of the key of the query that synchronizes a group. */
export const GROUP_SYNC_KEY = "groupSync";

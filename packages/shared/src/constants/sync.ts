import { BYTES_PER_MIB } from "./units";

/**
 * Maximum number of mutations in one `POST /groups/{id}/mutations` batch; the client splits beyond it.
 *
 * See "Synchronization cycle" in `docs/dev/plan/synchronization.md`.
 */
export const MAX_MUTATIONS_PER_BATCH = 50;

/**
 * Maximum size of one mutation batch, in bytes: 1 MiB; the client splits beyond it.
 *
 * See "Edge cases and guarantees" in `docs/dev/plan/synchronization.md`.
 */
export const MAX_MUTATION_BATCH_BYTES = BYTES_PER_MIB;

/**
 * Number of rows per `/snapshot` page: the default and largest `limit`.
 *
 * See `docs/dev/plan/openapi.yaml` and "Pagination" in `docs/dev/plan/synchronization.md`.
 */
export const SNAPSHOT_PAGE_SIZE = 500;

/**
 * Number of log entries per `/changes` page: the default and largest `limit`.
 *
 * See `docs/dev/plan/openapi.yaml` and "Pagination" in `docs/dev/plan/synchronization.md`.
 */
export const CHANGES_PAGE_SIZE = 500;

/**
 * Number of items per page of the local lists read from Dexie or Drift: expenses, activity feed, groups.
 *
 * See "Pagination" in `docs/dev/plan/synchronization.md`.
 */
export const LOCAL_LIST_PAGE_SIZE = 50;

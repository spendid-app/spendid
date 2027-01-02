import {
  applyMutations,
  readChanges,
  readSnapshot,
  type ChangesPage,
  type MutationResult,
  type ReadSnapshotData,
  type SnapshotPage,
} from "@spendid/client";
import { accountHeaders } from "../api/account";
import { ApiError } from "../api/errors";
import { sendWithinRateLimit, type Wait } from "../api/rateLimit";
import { SYNC_PAGE_ROWS } from "../config/sync";
import { toSentMutation, type QueuedMutation } from "./mutations";

/** The group that a request is about, and the account that it is meant for. */
export interface GroupTarget {
  readonly groupId: string;
  /** Account that the page showed when it asked, which every request names; `undefined` when it showed none yet. */
  readonly accountId: string | undefined;
}

/** The group that a synchronization sends its requests about. */
export interface SyncTarget extends GroupTarget {
  /** Waits before a request over a rate limit is sent again. */
  readonly wait: Wait;
}

/**
 * Whether a request failed because the group is gone for this account.
 *
 * 410 `group_deleted` for a member of a deleted group, 404 `not_found` for an unknown group or an account that is no
 * longer a member of it.
 */
export function isGroupGone(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.failure.kind !== "rejected") {
    return false;
  }

  return error.failure.code === "group_deleted" || error.failure.code === "not_found";
}

/**
 * Whether a batch failed as a whole for a reason of its own, which does not keep the group from being read.
 *
 * A lost session, a client too old, an unreachable server or a gone group would fail every other request as well.
 */
export function isBatchFailure(error: unknown): error is ApiError {
  if (!(error instanceof ApiError) || isGroupGone(error)) {
    return false;
  }

  return error.failure.kind === "rejected" || error.failure.kind === "unexpected";
}

/**
 * Reads the log of a group after an entry, page by page, until the last page or a page that requires a reset.
 *
 * @param target - The group and the account.
 * @param since - Number of the last entry the copy applied.
 * @param sinceEntryId - Identifier of that entry, sent unless `since` is 0.
 * @returns Every page read, in order.
 */
export async function readChangesFrom(
  target: SyncTarget,
  since: number,
  sinceEntryId: string | null,
): Promise<ChangesPage[]> {
  const pages: ChangesPage[] = [];
  let position = { seq: since, entryId: sinceEntryId };
  let hasNext: boolean;

  do {
    const { seq, entryId } = position;
    const query = {
      since: seq,
      ...(seq === 0 || entryId === null ? {} : { sinceEntryId: entryId }),
      limit: SYNC_PAGE_ROWS,
    };
    const { data: page } = await sendWithinRateLimit(
      async () =>
        await readChanges({
          path: { groupId: target.groupId },
          headers: accountHeaders(target.accountId),
          query,
          throwOnError: true,
        }),
      target.wait,
    );
    pages.push(page);
    position = { seq: page.nextSeq, entryId: page.nextEntryId };
    hasNext = page.hasMore && !page.resetRequired;
  } while (hasNext);

  return pages;
}

/**
 * Reads the snapshot of a group, page by page.
 *
 * @param target - The group and the account.
 * @returns Every page, in order.
 */
export async function readSnapshotPages(target: SyncTarget): Promise<SnapshotPage[]> {
  const pages: SnapshotPage[] = [];
  let cursor: string | null = null;

  do {
    const query: ReadSnapshotData["query"] = { limit: SYNC_PAGE_ROWS, ...(cursor === null ? {} : { cursor }) };
    const { data: page }: { data: SnapshotPage } = await sendWithinRateLimit(
      async () =>
        await readSnapshot({
          path: { groupId: target.groupId },
          headers: accountHeaders(target.accountId),
          query,
          throwOnError: true,
        }),
      target.wait,
    );
    pages.push(page);
    cursor = page.nextCursor;
  } while (cursor !== null);

  return pages;
}

/**
 * Sends a batch of mutations of a group.
 *
 * The server judges each mutation: one that it cannot accept is rejected alone, and leaves the outbox.
 *
 * @param target - The group and the account.
 * @param batch - The mutations, in their order.
 * @returns One result per mutation, in the order of the batch.
 */
export async function sendBatch(target: SyncTarget, batch: readonly QueuedMutation[]): Promise<MutationResult[]> {
  const { data } = await sendWithinRateLimit(
    async () =>
      await applyMutations({
        path: { groupId: target.groupId },
        headers: accountHeaders(target.accountId),
        body: { mutations: batch.map((mutation) => toSentMutation(mutation)) },
        /* The generated check would refuse the whole batch for one mutation, which the server rejects alone. */
        requestValidator: undefined,
        throwOnError: true,
      }),
    target.wait,
  );

  return data.results;
}

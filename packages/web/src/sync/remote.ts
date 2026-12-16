import {
  applyMutations,
  readChanges,
  readSnapshot,
  type ChangesPage,
  type MutationResult,
  type SnapshotPage,
} from "@spendid/client";
import { ApiError } from "../api/errors";
import { toSentMutation, type QueuedMutation } from "./mutations";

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
 * Reads the log of a group after an entry, page by page, until the last page or a page that requires a reset.
 *
 * @param groupId - The group.
 * @param since - Number of the last entry the copy applied.
 * @param sinceEntryId - Identifier of that entry, sent unless `since` is 0.
 * @returns Every page read, in order.
 */
export async function readChangesFrom(
  groupId: string,
  since: number,
  sinceEntryId: string | null,
): Promise<ChangesPage[]> {
  const { data: page } = await readChanges({
    path: { groupId },
    query: { since, ...(since === 0 || sinceEntryId === null ? {} : { sinceEntryId }) },
    throwOnError: true,
  });

  if (!page.hasMore || page.resetRequired) {
    return [page];
  }

  return [page, ...(await readChangesFrom(groupId, page.nextSeq, page.nextEntryId))];
}

/**
 * Reads the snapshot of a group, page by page.
 *
 * @param groupId - The group.
 * @param cursor - Cursor of the page to read, none for the first one.
 * @returns Every page, in order.
 */
export async function readSnapshotFrom(groupId: string, cursor?: string): Promise<SnapshotPage[]> {
  const { data: page } = await readSnapshot({
    path: { groupId },
    query: cursor === undefined ? {} : { cursor },
    throwOnError: true,
  });

  if (page.nextCursor === null) {
    return [page];
  }

  return [page, ...(await readSnapshotFrom(groupId, page.nextCursor))];
}

/**
 * Sends a batch of mutations of a group.
 *
 * @returns One result per mutation, in the order of the batch.
 */
export async function sendBatch(groupId: string, batch: readonly QueuedMutation[]): Promise<MutationResult[]> {
  const { data } = await applyMutations({
    path: { groupId },
    body: { mutations: batch.map((mutation) => toSentMutation(mutation)) },
    throwOnError: true,
  });

  return data.results;
}

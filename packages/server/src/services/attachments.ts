import type { ServerLimits } from "@spendid/shared";
import type { Kysely } from "kysely";
import type { Database, Executor } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { GroupLogListener } from "../models/group-log";
import type { Media, MediaVariant, StoredMedia } from "../models/media";
import type { GroupMembership } from "../models/memberships";
import { appendLogEntry } from "../repositories/change-log";
import { hasLiveExpense } from "../repositories/expense-reads";
import { listExpenseMedia, readExpenseMedia } from "../repositories/media-reads";
import { deleteMedia } from "../repositories/media-writes";
import type { MediaFiles } from "../storage/media-files";
import { ApiError } from "../utils/errors";
import type { ConcurrencyLimit } from "../utils/concurrency-limit";
import { createLogger } from "../utils/logger";
import type { Clock } from "../utils/time";
import { announceLogAdvance, logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";
import { lockMembership } from "./membership-access";

const log = createLogger("media");

/** What the attachment routes need from the server. */
export type AttachmentDependencies = {
  readonly db: Kysely<Database>;
  /** Clock of the timestamps written. */
  readonly now: Clock;
  readonly limits: Pick<ServerLimits, "photosPerExpense" | "photoBytes">;
  readonly files: MediaFiles;
  /** Bound of the images re-encoded at once, shared by every upload of the server. */
  readonly imageEncodes: ConcurrencyLimit;
  /** Told after the commit of each upload or deletion that wrote a log row. */
  readonly onGroupLogAdvanced: GroupLogListener;
};

/** Photo of a download: its re-encoded bytes and their type. */
export type MediaContent = {
  readonly mime: Media["mime"];
  readonly content: Uint8Array<ArrayBuffer>;
};

/**
 * Keeps of a stored photo what the API serves, without the keys of its files.
 *
 * @param media - Photo as the repositories read it.
 */
export function toMedia(media: StoredMedia): Media {
  return {
    id: media.id,
    expenseId: media.expenseId,
    mime: media.mime,
    size: media.size,
  };
}

/**
 * Checks that a group has an expense that is not deleted: a deleted expense has no photo to show or change.
 *
 * @throws {ApiError} `not_found` for an unknown or deleted expense.
 */
export async function assertLiveExpense(executor: Executor, groupId: string, expenseId: string): Promise<void> {
  if (!(await hasLiveExpense(executor, groupId, expenseId))) {
    throw new ApiError("not_found", "The expense does not exist in this group.");
  }
}

/**
 * Actor and time of the log row of a change of the photos.
 *
 * @param membership - Membership of the caller.
 */
export function mediaLogContext(
  dependencies: Pick<AttachmentDependencies, "now">,
  membership: GroupMembership,
): LogContext {
  return {
    actorUserId: membership.userId,
    now: dependencies.now(),
  };
}

function mediaNotFound(): ApiError {
  return new ApiError("not_found", "The photo does not exist for this expense.");
}

/**
 * Lists the photos of a live expense, oldest first.
 *
 * @param expenseId - Expense of the group.
 * @throws {ApiError} `not_found` for an unknown or deleted expense.
 */
export async function listAttachments(db: Kysely<Database>, groupId: string, expenseId: string): Promise<Media[]> {
  await assertLiveExpense(db, groupId, expenseId);

  return (await listExpenseMedia(db, groupId, expenseId)).map(toMedia);
}

/**
 * Reads the re-encoded file of a photo of a live expense, or its thumbnail.
 *
 * @param mediaId - Photo of the expense.
 * @param variant - The image, or its thumbnail.
 * @throws {ApiError} `not_found` for an unknown or deleted expense, or a photo it does not have.
 */
export async function readAttachmentFile(
  dependencies: Pick<AttachmentDependencies, "db" | "files">,
  groupId: string,
  expenseId: string,
  mediaId: string,
  variant: MediaVariant,
): Promise<MediaContent> {
  const { db, files } = dependencies;

  await assertLiveExpense(db, groupId, expenseId);

  const media = await readExpenseMedia(db, groupId, expenseId, mediaId);

  if (media === undefined) {
    throw mediaNotFound();
  }

  return {
    mime: media.mime,
    content: await files.read(variant === "thumbnail" ? media.thumbnailKey : media.storageKey),
  };
}

/**
 * Deletes a photo of a live expense and its files, and writes a `media` delete row of the group log.
 *
 * The files are deleted once the transaction is committed, so a rolled back deletion keeps them.
 *
 * @param mediaId - Photo of the expense.
 * @throws {ApiError} `not_found` for an unknown or deleted expense, or a photo it does not have.
 */
export async function deleteAttachment(
  dependencies: AttachmentDependencies,
  membership: GroupMembership,
  expenseId: string,
  mediaId: string,
): Promise<void> {
  const groupId = membership.group.id;
  const context = mediaLogContext(dependencies, membership);
  const { media, seq } = await writeTransaction(dependencies.db, async (trx) => {
    await lockMembership(trx, membership);
    await assertLiveExpense(trx, groupId, expenseId);

    const stored = await readExpenseMedia(trx, groupId, expenseId, mediaId);

    if (stored === undefined) {
      throw mediaNotFound();
    }

    await deleteMedia(trx, groupId, expenseId, mediaId);

    const written = await appendLogEntry(trx, groupId, logEntry("media", mediaId, "delete", context, { expenseId }));

    return {
      media: stored,
      seq: written.seq,
    };
  });

  log.debug("A receipt photo is deleted.", {
    groupId,
    expenseId,
    mediaId,
  });
  await dependencies.files.remove([media.storageKey, media.thumbnailKey]);
  announceLogAdvance(dependencies.onGroupLogAdvanced, groupId, seq);
}

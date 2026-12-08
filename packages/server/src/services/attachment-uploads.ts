import type { Executor } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import { encodePhoto, STORED_IMAGE_TYPE } from "../images/reencode";
import type { Media, StoredMedia } from "../models/media";
import type { GroupMembership } from "../models/memberships";
import { appendLogEntry } from "../repositories/change-log";
import { findExpenseMediaByDigest, listExpenseMedia } from "../repositories/media-reads";
import { insertMedia } from "../repositories/media-writes";
import type { MediaFiles } from "../storage/media-files";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";
import { assertLiveExpense, mediaLogContext, toMedia } from "./attachments";
import type { AttachmentDependencies } from "./attachments";
import { readImageUpload, reencodeUpload } from "./image-uploads";
import type { ImageUpload } from "./image-uploads";
import { announceLogAdvance, logEntry } from "./log-entries";
import { lockMembership } from "./membership-access";

const log = createLogger("media");

/** Algorithm of the digest of an upload, which tells a retried upload apart from a new photo. */
const UPLOAD_DIGEST_ALGORITHM = "sha256";

/** Outcome of the transaction of an upload: the photo, and the log row when this upload stored it. */
type UploadOutcome = {
  readonly media: StoredMedia;
  /** Number of the log row written, `undefined` when an earlier upload of the same bytes already stored the photo. */
  readonly seq: number | undefined;
};

/**
 * Checks that an expense may get the photo of an upload.
 *
 * @returns The photo an earlier upload of the same bytes stored, which the upload answers again; `undefined` when
 *   the photo is new and within the limit.
 * @throws {ApiError} `not_found` for an unknown or deleted expense, `limit_reached` when the expense already has the
 *   maximum number of photos.
 */
async function checkUpload(
  executor: Executor,
  groupId: string,
  expenseId: string,
  uploadDigest: Uint8Array,
  maxPhotos: number,
): Promise<StoredMedia | undefined> {
  await assertLiveExpense(executor, groupId, expenseId);

  const earlier = await findExpenseMediaByDigest(executor, groupId, expenseId, uploadDigest);

  if (earlier !== undefined) {
    return earlier;
  }

  if ((await listExpenseMedia(executor, groupId, expenseId)).length >= maxPhotos) {
    throw new ApiError("limit_reached", `The expense already has ${maxPhotos} photos.`);
  }

  return undefined;
}

/** Writes a file after others, and deletes those others when it fails, so that no file is left behind. */
async function writeAfter(files: MediaFiles, written: readonly string[], content: Uint8Array): Promise<string> {
  try {
    return await files.write(content);
  } catch (error) {
    await files.remove(written);
    throw error;
  }
}

/** Re-encodes the upload and writes the image and its thumbnail, before the transaction that references them. */
async function writePhotoFiles(
  dependencies: AttachmentDependencies,
  upload: ImageUpload,
  expenseId: string,
): Promise<StoredMedia> {
  const { files, imageEncodes } = dependencies;
  const encoded = await reencodeUpload(imageEncodes, async () => await encodePhoto(upload.content, upload.mime));
  const storageKey = await files.write(encoded.image);

  return {
    id: Bun.randomUUIDv7(),
    expenseId,
    mime: STORED_IMAGE_TYPE,
    size: encoded.image.byteLength,
    storageKey,
    thumbnailKey: await writeAfter(files, [storageKey], encoded.thumbnail),
  };
}

/**
 * Stores the photo under the group lock, where its checks run again.
 *
 * Two uploads at the same time then never both pass the limit, nor both store the same bytes.
 */
async function storeUnderLock(
  dependencies: AttachmentDependencies,
  membership: GroupMembership,
  photo: StoredMedia,
  uploadDigest: Uint8Array,
): Promise<UploadOutcome> {
  const groupId = membership.group.id;
  const context = mediaLogContext(dependencies, membership);

  return await writeTransaction(dependencies.db, async (trx) => {
    await lockMembership(trx, membership);

    const earlier = await checkUpload(
      trx,
      groupId,
      photo.expenseId,
      uploadDigest,
      dependencies.limits.photosPerExpense,
    );

    if (earlier !== undefined) {
      return {
        media: earlier,
        seq: undefined,
      };
    }

    await insertMedia(trx, {
      ...photo,
      groupId,
      uploadDigest,
      createdAt: context.now,
    });

    const { seq } = await appendLogEntry(
      trx,
      groupId,
      logEntry("media", photo.id, "upsert", context, { expenseId: photo.expenseId }),
    );

    return {
      media: photo,
      seq,
    };
  });
}

/**
 * Stores a receipt photo of an expense: re-encoded to webp without metadata, with a thumbnail, never the original.
 *
 * The cheap checks run first, so that a refused upload is never decoded; they run again under the group lock. The same
 * bytes uploaded again for the same expense, as a client does when it retries an upload whose answer it lost, answer
 * the photo they already stored, without storing or logging it again. A new photo writes a `media` row of the group
 * log, announced once committed.
 *
 * @param dependencies - Database, clock, limits, files, bound of the re-encodings and listener of the log.
 * @param membership - Membership of the caller, as the membership check read it.
 * @param expenseId - Expense of the group.
 * @param file - File of the multipart body.
 * @returns The stored photo.
 * @throws {ApiError} `payload_too_large` above the photo limit, `invalid_request` for a file that is not a jpeg, png
 *   or webp image, `not_found` for an unknown or deleted expense, `limit_reached` beyond the photos of an expense.
 */
export async function uploadAttachment(
  dependencies: AttachmentDependencies,
  membership: GroupMembership,
  expenseId: string,
  file: File,
): Promise<Media> {
  const { db, files, limits } = dependencies;
  const groupId = membership.group.id;
  const upload = await readImageUpload(file, limits.photoBytes);
  const uploadDigest = new Bun.CryptoHasher(UPLOAD_DIGEST_ALGORITHM).update(upload.content).digest();
  const earlier = await checkUpload(db, groupId, expenseId, uploadDigest, limits.photosPerExpense);

  if (earlier !== undefined) {
    log.debug("An upload of a receipt photo is answered with the photo the same bytes stored.", {
      groupId,
      expenseId,
      mediaId: earlier.id,
    });

    return toMedia(earlier);
  }

  const photo = await writePhotoFiles(dependencies, upload, expenseId);
  const written = [photo.storageKey, photo.thumbnailKey];
  let outcome: UploadOutcome;

  try {
    outcome = await storeUnderLock(dependencies, membership, photo, uploadDigest);
  } catch (error) {
    await files.remove(written);
    throw error;
  }

  log.debug("A receipt photo is stored.", {
    groupId,
    expenseId,
    mediaId: outcome.media.id,
    replayed: outcome.seq === undefined,
  });

  if (outcome.seq === undefined) {
    await files.remove(written);
  } else {
    announceLogAdvance(dependencies.onGroupLogAdvanced, groupId, outcome.seq);
  }

  return toMedia(outcome.media);
}

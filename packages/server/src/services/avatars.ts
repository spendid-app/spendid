import { AVATAR_MAX_BYTES } from "@spendid/shared";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import { encodeAvatar } from "../images/reencode";
import type { User } from "../models/users";
import { shareLiveGroup } from "../repositories/membership-reads";
import { readProfile, swapAvatarKey } from "../repositories/users";
import type { PreviousAvatar } from "../repositories/users";
import type { MediaFiles } from "../storage/media-files";
import type { ConcurrencyLimit } from "../utils/concurrency-limit";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";
import { readImageUpload, reencodeUpload } from "./image-uploads";
import { getProfile } from "./users";

const log = createLogger("media");

/** What the profile photo routes need from the server. */
export type AvatarDependencies = {
  readonly db: Kysely<Database>;
  readonly files: MediaFiles;
  /** Bound of the images re-encoded at once, shared by every upload of the server. */
  readonly imageEncodes: ConcurrencyLimit;
};

function accountGone(): ApiError {
  return new ApiError("unauthenticated", "The account of this session no longer exists.");
}

/** Sets or clears the key of the photo of an account, and deletes the file of the photo it replaces once committed. */
async function swapAvatar(dependencies: AvatarDependencies, userId: string, key: string | null): Promise<void> {
  const { db, files } = dependencies;
  let previous: PreviousAvatar | undefined;

  try {
    previous = await writeTransaction(db, async (trx) => await swapAvatarKey(trx, userId, key));
  } catch (error) {
    await files.remove(key === null ? [] : [key]);
    throw error;
  }

  if (previous === undefined) {
    await files.remove(key === null ? [] : [key]);
    throw accountGone();
  }

  if (previous.key !== null) {
    await files.remove([previous.key]);
  }
}

/**
 * Replaces the profile photo of the signed-in account, outside any group log.
 *
 * The upload is re-encoded to webp and downscaled, without metadata; the original is never stored.
 *
 * @param dependencies - Database, media files and the bound of the images re-encoded at once.
 * @param userId - Signed-in account.
 * @param file - File of the multipart body.
 * @returns The profile after the change.
 * @throws {ApiError} `payload_too_large` above {@link AVATAR_MAX_BYTES}, `invalid_request` for a file that is not a
 *   jpeg, png or webp image, `unauthenticated` when the account no longer exists.
 */
export async function replaceAvatar(dependencies: AvatarDependencies, userId: string, file: File): Promise<User> {
  const upload = await readImageUpload(file, AVATAR_MAX_BYTES);
  const image = await reencodeUpload(
    dependencies.imageEncodes,
    async () => await encodeAvatar(upload.content, upload.mime),
  );

  await swapAvatar(dependencies, userId, await dependencies.files.write(image));
  log.debug("The profile photo of an account is replaced.", { userId });

  return await getProfile(dependencies.db, userId);
}

/**
 * Removes the profile photo of the signed-in account, outside any group log; clients show initials instead.
 *
 * @param dependencies - Database and media files.
 * @param userId - Signed-in account.
 * @throws {ApiError} `unauthenticated` when the account no longer exists.
 */
export async function removeAvatar(dependencies: AvatarDependencies, userId: string): Promise<void> {
  await swapAvatar(dependencies, userId, null);
  log.debug("The profile photo of an account is removed.", { userId });
}

function avatarNotFound(): ApiError {
  return new ApiError("not_found", "The profile photo does not exist.");
}

/**
 * Tells whether an account may see the profile photo of another one.
 *
 * It sees its own, and that of a member of a group they both belong to, which is not deleted.
 */
async function maySeeAvatar(db: Kysely<Database>, viewerId: string, userId: string): Promise<boolean> {
  return viewerId === userId || (await shareLiveGroup(db, viewerId, userId));
}

/**
 * Reads the re-encoded file of the profile photo of an account.
 *
 * Access is checked before the photo is looked for, so that an account outside the shared groups learns nothing,
 * not even whether the other account has a photo.
 *
 * @param dependencies - Database and media files.
 * @param viewerId - Signed-in account.
 * @param userId - Account whose photo is read.
 * @throws {ApiError} `not_found` when the viewer is neither the account nor a member of a group it belongs to, or the
 *   account has no photo.
 */
export async function readAvatarFile(
  dependencies: AvatarDependencies,
  viewerId: string,
  userId: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const { db, files } = dependencies;

  if (!(await maySeeAvatar(db, viewerId, userId))) {
    throw avatarNotFound();
  }

  const key = (await readProfile(db, userId))?.avatarKey ?? null;

  if (key === null) {
    throw avatarNotFound();
  }

  return await files.read(key);
}

import { readdirSync } from "node:fs";
import type { Kysely } from "kysely";
import sharp from "sharp";
import { isMissingFile } from "../../src/utils/errors";
import type { Database } from "../../src/db/schema";
import { STORED_IMAGE_TYPE } from "../../src/images/reencode";
import { insertMedia } from "../../src/repositories/media-writes";
import { MediaFiles } from "../../src/storage/media-files";
import { FIXTURE_NOW, insertExpenseRow } from "./group-rows";
import type { GroupFixture } from "./groups";

async function tinyWebp(): Promise<Uint8Array> {
  return await sharp({
    create: { width: 2, height: 2, channels: 3, background: "#808080" },
  })
    .webp()
    .toBuffer();
}

/**
 * Writes a live expense of a fixture group, paid by the first participant of the group.
 *
 * @param db - Migrated test database.
 * @param group - Group with at least one member.
 * @returns The identifier of the expense.
 */
export async function insertLiveExpense(db: Kysely<Database>, group: GroupFixture): Promise<string> {
  const [payerId] = group.participantIds.values();

  if (payerId === undefined) {
    throw new Error("The group of the expense has no participant.");
  }

  const expenseId = Bun.randomUUIDv7();

  await insertExpenseRow(db, group.id, { id: expenseId, payerId });

  return expenseId;
}

/**
 * Stores a photo of an expense straight into the database and the folder of the media files, as an upload would.
 *
 * @param db - Migrated test database.
 * @param storageDir - Folder of the media files of the application under test.
 * @param groupId - Group of the expense.
 * @param expenseId - Live expense of the group.
 * @returns The identifier of the photo.
 */
export async function insertStoredPhoto(
  db: Kysely<Database>,
  storageDir: string,
  groupId: string,
  expenseId: string,
): Promise<string> {
  const files = new MediaFiles(storageDir);
  const image = await tinyWebp();
  const id = Bun.randomUUIDv7();

  await insertMedia(db, {
    id,
    groupId,
    expenseId,
    mime: STORED_IMAGE_TYPE,
    size: image.byteLength,
    storageKey: await files.write(image),
    thumbnailKey: await files.write(image),
    uploadDigest: new Bun.CryptoHasher("sha256").update(id).digest(),
    createdAt: FIXTURE_NOW,
  });

  return id;
}

/**
 * Lists the files of a storage folder.
 *
 * @param directory - Storage folder, which the first upload creates.
 * @returns The names of its files, none before the first upload.
 */
export function storedFiles(directory: string): string[] {
  try {
    return readdirSync(directory);
  } catch (error) {
    if (!isMissingFile(error)) {
      throw error;
    }

    return [];
  }
}

/**
 * Reads the key of the profile photo of an account.
 *
 * @param db - Database of the account.
 * @param userId - Account.
 * @returns The key of the file, `null` without a photo.
 */
export async function readAvatarKey(db: Kysely<Database>, userId: string): Promise<string | null> {
  const row = await db.selectFrom("users").select("avatar_key").where("id", "=", userId).executeTakeFirstOrThrow();

  return row.avatar_key;
}

/**
 * Reads the key of the profile photo of an account, which must have one.
 *
 * @param db - Database of the account.
 * @param userId - Account.
 * @returns The key of the file.
 * @throws {Error} The account has no profile photo.
 */
export async function requireAvatarKey(db: Kysely<Database>, userId: string): Promise<string> {
  const key = await readAvatarKey(db, userId);

  if (key === null) {
    throw new Error("The account has no profile photo.");
  }

  return key;
}

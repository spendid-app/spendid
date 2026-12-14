import { resolve } from "node:path";

/**
 * Tells the backup service which folder holds the media, without giving it the configuration of the server.
 *
 * @param storageDir - `STORAGE_DIR`, written as an absolute path since the reader runs from another folder.
 * @param recordPath - `STORAGE_DIR_RECORD`, a file on a volume that the backup service reads.
 */
export async function recordStorageDir(storageDir: string, recordPath: string): Promise<void> {
  await Bun.write(recordPath, resolve(storageDir));
}

import type { Dirent } from "node:fs";
import { lstat, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { createLogger } from "../utils/logger";
import { chunksOf, mapInSequence } from "../utils/sequence";

const log = createLogger("media");

/** Extension of every stored file: images are all re-encoded to webp. */
const FILE_EXTENSION = ".webp";

/** Shape of a key the store creates: a random UUID and the extension, never a name that came from a client. */
const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

/** Files whose status one step of a listing reads at the same time. */
const STATUS_READS_AT_ONCE = 100;

/** Code of a system error for a file or folder that does not exist. */
const MISSING_FILE_CODE = "ENOENT";

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === MISSING_FILE_CODE;
}

/**
 * Raised for a key that the store did not create, before any file is touched.
 *
 * Keys come from the database, so this signals a corrupted row, never a client input.
 */
export class InvalidStorageKeyError extends Error {
  constructor() {
    super("The storage key does not have the shape of a key the media store creates.");
    this.name = "InvalidStorageKeyError";
  }
}

/**
 * Files of the media (receipt photos, their thumbnails and profile photos) in one folder of the local disk.
 *
 * Each file is named by a random key the store creates, so no path ever comes from a client.
 */
export class MediaFiles {
  readonly #directory: string;

  /** @param directory - Folder of the files, `STORAGE_DIR`; created with its parents on the first write. */
  constructor(directory: string) {
    this.#directory = directory;
  }

  #pathOf(key: string): string {
    if (!KEY_PATTERN.test(key)) {
      throw new InvalidStorageKeyError();
    }

    return join(this.#directory, key);
  }

  /**
   * Writes a new file under a new random key.
   *
   * @param content - Bytes of the file, already re-encoded.
   * @returns The key of the file, to store in the database.
   */
  async write(content: Uint8Array): Promise<string> {
    const key = `${crypto.randomUUID()}${FILE_EXTENSION}`;

    await mkdir(this.#directory, { recursive: true });
    await Bun.write(this.#pathOf(key), content);
    log.debug("A media file is written.", { bytes: content.byteLength });

    return key;
  }

  /**
   * Reads a whole file.
   *
   * @param key - Key returned by {@link write}.
   * @returns The bytes of the file.
   * @throws When the file is missing or cannot be read.
   */
  async read(key: string): Promise<Uint8Array<ArrayBuffer>> {
    return await Bun.file(this.#pathOf(key)).bytes();
  }

  /**
   * Lists the files that the store wrote and that were last written before a time.
   *
   * Only the regular files directly in the folder whose name has the shape of a key count: a symbolic link, a folder
   * or a file of another name is never listed, so nothing outside the folder can be reached through the result.
   *
   * @param cutoff - Time in milliseconds since the epoch; a file written at that time or after it is left out.
   * @returns The keys of the files, in no order; none when the folder does not exist yet.
   */
  async listWrittenBefore(cutoff: number): Promise<string[]> {
    const names = (await this.#listEntries())
      .filter((entry) => entry.isFile() && KEY_PATTERN.test(entry.name))
      .map((entry) => entry.name);
    const written = await mapInSequence(chunksOf(names, STATUS_READS_AT_ONCE), async (chunk) =>
      Promise.all(chunk.map(async (key) => ((await this.#isRegularFileWrittenBefore(key, cutoff)) ? [key] : []))),
    );

    return written.flat(2);
  }

  async #listEntries(): Promise<Dirent[]> {
    try {
      return await readdir(this.#directory, { withFileTypes: true });
    } catch (error) {
      if (isMissingFile(error)) {
        return [];
      }

      throw error;
    }
  }

  /** Reads the status of the entry itself, never of what a link points to; a file deleted meanwhile is left out. */
  async #isRegularFileWrittenBefore(key: string, cutoff: number): Promise<boolean> {
    try {
      const status = await lstat(this.#pathOf(key));

      return status.isFile() && status.mtimeMs < cutoff;
    } catch (error) {
      if (isMissingFile(error)) {
        return false;
      }

      throw error;
    }
  }

  /**
   * Deletes files; a file already gone counts as deleted.
   *
   * A failure is logged and does not throw: it runs after the commit that dropped the rows of the files, which an error
   * could no longer undo, and leaves at worst a file that nothing references.
   *
   * @param keys - Keys returned by {@link write}.
   */
  async remove(keys: readonly string[]): Promise<void> {
    log.debug("Media files are deleted.", { files: keys.length });
    await Promise.all(
      keys.map(async (key) => {
        try {
          await rm(this.#pathOf(key), { force: true });
        } catch (error) {
          log.error("A media file could not be deleted.", error);
        }
      }),
    );
  }
}

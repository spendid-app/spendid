import type { Dirent } from "node:fs";
import { lstat, mkdir, readdir, rename, rm, utimes } from "node:fs/promises";
import { join } from "node:path";
import { isMissingFile } from "../utils/errors";
import { createLogger } from "../utils/logger";
import { chunksOf, mapInSequence, sum } from "../utils/sequence";

const log = createLogger("media");

/** Extension of every stored file: images are all re-encoded to webp. */
const FILE_EXTENSION = ".webp";

/** Shape of a key the store creates: a random UUID and the extension, never a name that came from a client. */
const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

/** Folder of the files set aside, directly in the folder of the store so that a backup of it holds them too. */
const QUARANTINE_FOLDER = "quarantine";

/** Files whose status one step of a listing reads at the same time. */
const STATUS_READS_AT_ONCE = 100;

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
 * Each file is named by a random key the store creates, so no path ever comes from a client. A file can be set aside in
 * the quarantine, a subfolder where it is no longer served and from which it can be put back.
 */
export class MediaFiles {
  readonly #directory: string;
  readonly #quarantine: string;

  /** @param directory - Folder of the files, `STORAGE_DIR`; created with its parents on the first write. */
  constructor(directory: string) {
    this.#directory = directory;
    this.#quarantine = join(directory, QUARANTINE_FOLDER);
  }

  #pathOf(key: string, folder: string = this.#directory): string {
    if (!KEY_PATTERN.test(key)) {
      throw new InvalidStorageKeyError();
    }

    return join(folder, key);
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
    return await this.#listKeysDatedBefore(this.#directory, cutoff);
  }

  /**
   * Lists the files of the quarantine that were moved there before a time, under the rules of {@link listWrittenBefore}.
   *
   * @param cutoff - Time in milliseconds since the epoch; a file moved at that time or after it is left out. Every file
   * is listed with `Number.POSITIVE_INFINITY`.
   * @returns The keys of the files, in no order; none when nothing was ever set aside.
   */
  async listQuarantinedBefore(cutoff: number): Promise<string[]> {
    return await this.#listKeysDatedBefore(this.#quarantine, cutoff);
  }

  async #listKeysDatedBefore(folder: string, cutoff: number): Promise<string[]> {
    const names = (await this.#listEntries(folder))
      .filter((entry) => entry.isFile() && KEY_PATTERN.test(entry.name))
      .map((entry) => entry.name);
    const dated = await mapInSequence(chunksOf(names, STATUS_READS_AT_ONCE), async (chunk) =>
      Promise.all(
        chunk.map(async (key) =>
          (await this.#isRegularFileDatedBefore(this.#pathOf(key, folder), cutoff)) ? [key] : [],
        ),
      ),
    );

    return dated.flat(2);
  }

  async #listEntries(folder: string): Promise<Dirent[]> {
    try {
      return await readdir(folder, { withFileTypes: true });
    } catch (error) {
      if (isMissingFile(error)) {
        return [];
      }

      throw error;
    }
  }

  /** Reads the status of the entry itself, never of what a link points to; a file deleted meanwhile is left out. */
  async #isRegularFileDatedBefore(path: string, cutoff: number): Promise<boolean> {
    try {
      const status = await lstat(path);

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
    await this.#attemptOnEach(keys, "A media file could not be deleted.", async (key) => {
      await rm(this.#pathOf(key), { force: true });
    });
  }

  /**
   * Moves files to the quarantine, dating each from the move; a failure is logged and leaves the file in place.
   *
   * @param keys - Keys returned by {@link write}.
   * @param movedAt - Time of the move, in milliseconds since the epoch, which {@link listQuarantinedBefore} compares.
   * @returns The number of files moved.
   */
  async quarantine(keys: readonly string[], movedAt: number): Promise<number> {
    if (keys.length === 0) {
      return 0;
    }

    const date = new Date(movedAt);

    await mkdir(this.#quarantine, { recursive: true });

    return await this.#attemptOnEach(keys, "A media file could not be moved to the quarantine.", async (key) => {
      // Dated before the move: a server stopped between the two never leaves in the quarantine a file that looks old
      // enough to be erased.
      await utimes(this.#pathOf(key), date, date);
      await rename(this.#pathOf(key), this.#pathOf(key, this.#quarantine));
    });
  }

  /**
   * Puts files of the quarantine back; a failure is logged and leaves the file in the quarantine.
   *
   * @param keys - Keys of quarantined files.
   * @returns The number of files put back.
   */
  async restore(keys: readonly string[]): Promise<number> {
    return await this.#attemptOnEach(keys, "A media file could not be put back from the quarantine.", async (key) => {
      await rename(this.#pathOf(key, this.#quarantine), this.#pathOf(key));
    });
  }

  /**
   * Deletes files of the quarantine; a failure is logged and does not throw.
   *
   * @param keys - Keys of quarantined files.
   * @returns The number of files deleted.
   */
  async removeQuarantined(keys: readonly string[]): Promise<number> {
    return await this.#attemptOnEach(keys, "A quarantined media file could not be deleted.", async (key) => {
      await rm(this.#pathOf(key, this.#quarantine), { force: true });
    });
  }

  async #attemptOnEach(
    keys: readonly string[],
    failureMessage: string,
    act: (key: string) => Promise<void>,
  ): Promise<number> {
    const done = await Promise.all(
      keys.map(async (key) => {
        try {
          await act(key);

          return 1;
        } catch (error) {
          log.error(failureMessage, error);

          return 0;
        }
      }),
    );

    return sum(done);
  }
}

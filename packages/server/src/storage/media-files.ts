import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { createLogger } from "../utils/logger";

const log = createLogger("media");

/** Extension of every stored file: images are all re-encoded to webp. */
const FILE_EXTENSION = ".webp";

/** Shape of a key the store creates: a random UUID and the extension, never a name that came from a client. */
const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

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
   * Deletes files; a file already gone counts as deleted.
   *
   * A failure is logged and does not throw: it runs after the commit that dropped the rows of the files, which an error
   * could no longer undo, and leaves at worst a file that nothing references.
   *
   * @param keys - Keys returned by {@link write}.
   */
  async remove(keys: readonly string[]): Promise<void> {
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

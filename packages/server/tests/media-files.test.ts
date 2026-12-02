import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { InvalidStorageKeyError, MediaFiles } from "../src/storage/media-files";
import { rejectionOf } from "./rejection";

const KEY_SHAPE = /^[0-9a-f-]{36}\.webp$/;

describe("media files", () => {
  const root = mkdtempSync(join(tmpdir(), "spendid-media-files-"));
  /** Not created yet: the first write creates it with its parents. */
  const directory = join(root, "nested", "media");
  const files = new MediaFiles(directory);

  afterAll(() => {
    rmSync(root, {
      recursive: true,
      force: true,
    });
  });

  test("writes a file under a new random key, creating the folder, and reads it back", async () => {
    const content = new Uint8Array([1, 2, 3]);
    const key = await files.write(content);

    expect(key).toMatch(KEY_SHAPE);
    expect(readdirSync(directory)).toContain(key);
    expect(await files.read(key)).toEqual(content);
    expect(await files.write(content)).not.toBe(key);
  });

  test("deletes files, and counts a file already gone as deleted", async () => {
    const kept = await files.write(new Uint8Array([4]));
    const removed = await files.write(new Uint8Array([5]));

    await files.remove([removed, removed]);

    expect(readdirSync(directory)).toContain(kept);
    expect(readdirSync(directory)).not.toContain(removed);
  });

  test("refuses a key it did not create, so that no path leaves its folder", async () => {
    const outside = ["../secret.webp", "..\\secret.webp", "/etc/passwd", "photo.jpg", ""];

    for (const key of outside) {
      // oxlint-disable-next-line no-await-in-loop -- each key is checked on its own
      expect(await rejectionOf(files.read(key))).toBeInstanceOf(InvalidStorageKeyError);
    }
  });

  test("logs and skips a key it did not create when deleting, after the commit that dropped it", async () => {
    const kept = await files.write(new Uint8Array([6]));

    await files.remove(["../escape.webp", kept]);

    expect(readdirSync(directory)).not.toContain(kept);
  });
});

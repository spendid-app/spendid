import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { waitUntil } from "./waiting";

let runFolder: string | undefined;

/**
 * Creates a folder for a test, under the one temporary folder of the run.
 *
 * @param name - What the folder is for, the start of its name.
 * @returns The path of the new, empty folder, removed with the others when the run ends.
 */
export function temporaryFolder(name: string): string {
  runFolder ??= mkdtempSync(join(tmpdir(), "spendid-tests-"));

  return mkdtempSync(join(runFolder, `${name}-`));
}

/** Removes a folder unless a file of it is still open, which only Windows refuses. */
function tryToRemove(folder: string): boolean {
  Bun.gc(true);

  try {
    rmSync(folder, { recursive: true, force: true });

    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EBUSY") {
      return false;
    }

    throw error;
  }
}

/**
 * Removes a temporary folder and all it holds.
 *
 * `bun:sqlite` keeps the file of a closed database open until its statements are garbage collected: the removal
 * collects them, and tries again while the file is still open.
 *
 * @param folder - Folder to remove, which may be gone already.
 * @throws {Error} A file of the folder stayed open.
 */
export async function removeFolder(folder: string): Promise<void> {
  await waitUntil(() => tryToRemove(folder));
}

/** Removes every folder of {@link temporaryFolder}, once no test uses them anymore. */
export async function removeTemporaryFolders(): Promise<void> {
  if (runFolder !== undefined) {
    await removeFolder(runFolder);
    runFolder = undefined;
  }
}

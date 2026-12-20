import type { MediaFiles } from "../../storage/media-files";

/**
 * Runs work that depends on files already written, and deletes those files when it fails, so that none is left behind.
 *
 * @param keys - Keys of the files written before the work, which only the success of the work keeps.
 * @throws The error of the work, once the files are deleted.
 */
export async function removeFilesOnFailure<Result>(
  files: MediaFiles,
  keys: readonly string[],
  work: () => Promise<Result>,
): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    await files.remove(keys);
    throw error;
  }
}

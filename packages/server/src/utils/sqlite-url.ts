import { win32 } from "node:path";
import { fileURLToPath } from "node:url";

/** Start of a `sqlite:` URL, whose scheme is case-insensitive. */
export const SQLITE_SCHEME = /^sqlite:/i;

/** Start of a path that names its Windows drive, as in `/C:/data`. */
const DRIVE_LETTER_PATH = /^\/[a-z]:/i;

/** A path such as `spendid.db`, which a file URL would silently move to the root. */
function isRelativeUrlPath(path: string): boolean {
  return path !== "" && !path.startsWith("/");
}

function toFilePath(fileUrl: URL, windows: boolean): string {
  if (windows && fileUrl.host === "") {
    const path = fileURLToPath(fileUrl, { windows: false });

    // Windows takes a path without a drive letter on the drive of the working folder.
    if (!DRIVE_LETTER_PATH.test(path)) {
      return win32.normalize(path);
    }
  }

  return fileURLToPath(fileUrl, { windows });
}

/**
 * Reads the path of the database file a `sqlite:` URL names.
 *
 * The URL is read as a file URL. On Windows, a path without a drive letter, such as `sqlite:///tmp/spendid.db`, is on
 * the drive of the working folder, and a host names a network share; on Linux and macOS, only `localhost` is a host.
 *
 * @param url - `sqlite:///path/to/file.db`.
 * @param windows - Whether to read the path as Windows does; the system of the process by default.
 * @returns The path, or `undefined` when the URL names no file by an absolute path.
 */
export function sqliteFilePath(url: string, windows: boolean = process.platform === "win32"): string | undefined {
  try {
    // URL refuses to switch a non-special scheme such as sqlite: to file:, so the prefix is replaced as text.
    const fileUrl = new URL(url.replace(SQLITE_SCHEME, "file:"));

    if (isRelativeUrlPath(new URL(url).pathname) || fileUrl.pathname.endsWith("/")) {
      return undefined;
    }

    return toFilePath(fileUrl, windows);
  } catch {
    // Both URL and fileURLToPath throw on what they cannot read, with the whole URL in their error.
    return undefined;
  }
}

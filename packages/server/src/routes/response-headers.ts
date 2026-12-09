/** Keeps a response, such as the payment methods in clear, out of every cache, of the browser and of any proxy. */
export const NO_STORE_CACHE_CONTROL = "no-store";

/** Header that applies {@link NO_STORE_CACHE_CONTROL}. */
export const NO_STORE_HEADERS = { "cache-control": NO_STORE_CACHE_CONTROL };

/** Header that keeps a browser from guessing a type other than the one declared. */
export const NOSNIFF_HEADERS = { "x-content-type-options": "nosniff" };

/**
 * Names the file of a download, so that a browser saves it instead of showing it.
 *
 * @param filename - Name of the saved file, never a name that a user sent.
 * @returns The value of `content-disposition`.
 */
export function attachmentDisposition(filename: string): string {
  return `attachment; filename="${filename}"`;
}

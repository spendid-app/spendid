/**
 * Names the CORS headers of a response.
 *
 * @param response - Response to read.
 * @returns The names of its `Access-Control-*` headers.
 */
export function corsHeaderNames(response: Response): string[] {
  return [...response.headers.keys()].filter((name) => name.startsWith("access-control-"));
}

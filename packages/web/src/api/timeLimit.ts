import { REQUEST_TIMEOUT_MS, UPLOAD_TIMEOUT_MS } from "../config/api";

/** Whether a request sends a file: the API takes one in a form only. */
function isUpload(request: Request): boolean {
  return request.headers.get("content-type")?.startsWith("multipart/form-data") === true;
}

/**
 * Gives a request a time limit, which covers its answer until the last byte.
 *
 * Past it, the request fails with a `TimeoutError`. The signal of the caller stays apart: once aborted, it alone tells a
 * cancellation. The `timeout` option of ofetch does nothing here, as ofetch ignores it for a request with a signal and
 * the generated client gives one to each.
 *
 * @param request - The request that the generated client is about to send.
 * @returns The same request, which its caller can still cancel.
 */
export function limitTime(request: Request): Request {
  const limit = AbortSignal.timeout(isUpload(request) ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS);

  return new Request(request, { signal: AbortSignal.any([request.signal, limit]) });
}

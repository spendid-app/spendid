import { REQUEST_TIMEOUT_MS, UPLOAD_TIMEOUT_MS } from "../config/api";

/** Whether a request sends a file: the API takes one in a form only. */
function isUpload(request: Request): boolean {
  return request.headers.get("content-type")?.startsWith("multipart/form-data") === true;
}

/**
 * Gives a signal that aborts with the first of several, and for its reason.
 *
 * It does what `AbortSignal.any` does, which is newer than some of the browsers that the build targets.
 */
function firstOf(signals: readonly AbortSignal[]): AbortSignal {
  const controller = new AbortController();

  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason);
    }

    signal.addEventListener(
      "abort",
      () => {
        controller.abort(signal.reason);
      },
      { signal: controller.signal },
    );
  }

  return controller.signal;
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

  return new Request(request, { signal: firstOf([request.signal, limit]) });
}

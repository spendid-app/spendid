import type { Client } from "@spendid/client";
import { ACCOUNT_HEADER, API_BASE_PATH, PROFILE_PATH } from "../config/api";
import { AccountChangedError } from "./accountChange";
import { shownAccountId } from "./account";
import { ApiError, classifyFailure, retryAfterMsOf } from "./errors";
import { limitTime } from "./timeLimit";

/**
 * Names the account that the page shows in a request, unless its caller named one.
 *
 * The read of the profile names none: it is how the page learns which account the session belongs to.
 */
function nameAccount(request: Request, path: string): Request {
  const accountId = shownAccountId();
  const isProfileRead = request.method === "GET" && path === PROFILE_PATH;

  if (accountId !== undefined && !isProfileRead && !request.headers.has(ACCOUNT_HEADER)) {
    request.headers.set(ACCOUNT_HEADER, accountId);
  }

  return request;
}

/**
 * Points the generated client at the API of the instance that serves the application.
 *
 * Requests carry the session cookie, name the account that the page shows, are sent once and have a time limit, past
 * which the server counts as unreachable. Every failure is thrown as an {@link ApiError}, or as an
 * {@link AccountChangedError} when the session belongs to another account. A request that its caller cancelled is not a
 * failure: it rejects with the reason of its signal.
 *
 * @param apiClient - The client to configure, usually the default one of `@spendid/client`.
 * @param origin - Origin of the page, which the server or the development proxy answers on.
 */
export function configureApiClient(apiClient: Client, origin: string): void {
  apiClient.setConfig({
    baseUrl: new URL(API_BASE_PATH, origin).href,
    credentials: "include",
    retry: 0,
    throwOnError: true,
  });
  apiClient.interceptors.request.use((request, options) => nameAccount(request, options.url));
  apiClient.interceptors.request.use(limitTime);
  apiClient.interceptors.error.use(function toApiError(error, response, _request, options): unknown {
    // This signal is that of the caller, which the time limit does not abort. Pinia Colada ignores a cancelled query only
    // when it rejects with this very reason.
    if (options.signal?.aborted) {
      return options.signal.reason;
    }

    const failure = classifyFailure(error, response);

    return failure.kind === "rejected" && failure.code === "account_mismatch"
      ? new AccountChangedError()
      : new ApiError(failure, retryAfterMsOf(response));
  });
}

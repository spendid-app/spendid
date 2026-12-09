import type { Client } from "@spendid/client";
import { API_BASE_PATH } from "../config/api";
import { ApiError, classifyFailure } from "./errors";

/**
 * Points the generated client at the API of the instance that serves the application.
 *
 * Requests carry the session cookie and are sent once, and every failure is thrown as an {@link ApiError}.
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
  apiClient.interceptors.error.use(function toApiError(error, response): ApiError {
    return new ApiError(classifyFailure(error, response));
  });
}

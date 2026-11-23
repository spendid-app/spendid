import type { ERROR_CODES, ErrorCode } from "@spendid/shared";

/** Error code answered with an HTTP status, as opposed to a code carried only by a mutation result. */
export type HttpErrorCode = {
  [Code in ErrorCode]: (typeof ERROR_CODES)[Code]["httpStatus"] extends number ? Code : never;
}[ErrorCode];

/**
 * Business error thrown by a route, a service or a middleware and answered by the global error handler.
 *
 * The handler answers with the HTTP status the shared error codes declare for its code, so a code cannot be sent
 * with another status.
 */
export class ApiError extends Error {
  /** Stable code sent in the error body; its HTTP status is the one declared for it. */
  readonly code: HttpErrorCode;

  /**
   * Creates a business error.
   *
   * @param code - Stable code of the error.
   * @param message - Full sentence sent to the client; it must not reveal internal details.
   */
  constructor(code: HttpErrorCode, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

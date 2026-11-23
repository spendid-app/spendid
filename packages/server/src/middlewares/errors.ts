import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { z } from "@hono/zod-openapi";
import { ERROR_CODES } from "@spendid/shared";
import type { ErrorBody } from "../models/error";
import { ApiError, type HttpErrorCode } from "../utils/errors";
import { logError } from "../utils/logger";

/** Message of the body answered for an unknown route. */
export const NOT_FOUND_MESSAGE = "The requested route does not exist.";

/** Message of the body answered for an unexpected error; the details stay in the server logs. */
export const INTERNAL_ERROR_MESSAGE = "An unexpected error occurred on the server.";

/** Outcome of the validation of one part of a request, as passed to the validation hook. */
type ValidationResult = {
  readonly success: boolean;
  readonly target: string;
  readonly error?: z.ZodError;
};

/**
 * Answers with the error body, using the HTTP status declared for the code.
 *
 * @param c - Context of the request.
 * @param code - Stable code of the error.
 * @param message - Full sentence sent to the client.
 * @returns The error response.
 */
function respondWithError(c: Context, code: HttpErrorCode, message: string): Response {
  const body: ErrorBody = {
    code,
    message,
  };

  return c.json(body, ERROR_CODES[code].httpStatus);
}

/**
 * Builds the message of a validation error: the target and path of each issue, then its message.
 *
 * @param target - Validated part of the request: `json`, `query`, `param`, `header`…
 * @param error - The validation error.
 * @returns A full sentence listing every issue.
 */
function describeValidationError(target: string, error: z.ZodError): string {
  const issues = error.issues.map(function describeIssue(issue): string {
    const path = [target, ...issue.path.map(String)].join(".");

    return `${path}: ${issue.message}`;
  });

  return `The request is invalid (${issues.join("; ")}).`;
}

/**
 * Answers every request whose parameters, query, headers or body do not match the schema of its route.
 *
 * Installed as the default hook of every OpenAPI router, so that validation errors share the error body.
 *
 * @param result - Outcome of the validation.
 * @param c - Context of the request.
 * @returns A 400 response with the `invalid_request` code, or nothing when the validation succeeded.
 */
export function handleValidation(result: ValidationResult, c: Context): Response | undefined {
  if (result.success || result.error === undefined) {
    return undefined;
  }

  return respondWithError(c, "invalid_request", describeValidationError(result.target, result.error));
}

/**
 * Answers a request that matches no route.
 *
 * @param c - Context of the request.
 * @returns A 404 response with the `not_found` code.
 */
export function handleNotFound(c: Context): Response {
  return respondWithError(c, "not_found", NOT_FOUND_MESSAGE);
}

/**
 * Global error handler: answers business errors with their code and turns any other error into a logged 500.
 *
 * A malformed request rejected by Hono itself (for example a body that is not JSON) becomes `invalid_request`.
 *
 * @param error - The error thrown while handling the request.
 * @param c - Context of the request.
 * @returns The error response.
 */
export function handleError(error: Error, c: Context): Response {
  if (error instanceof ApiError) {
    return respondWithError(c, error.code, error.message);
  }

  if (error instanceof HTTPException && error.status === ERROR_CODES.invalid_request.httpStatus) {
    return respondWithError(c, "invalid_request", `The request is invalid (${error.message}).`);
  }

  logError(`Unexpected error while handling ${c.req.method} ${c.req.path}.`, error);

  return respondWithError(c, "internal_error", INTERNAL_ERROR_MESSAGE);
}

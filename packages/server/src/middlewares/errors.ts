import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { z } from "@hono/zod-openapi";
import { ERROR_CODES } from "@spendid/shared";
import type { ErrorBody } from "../models/error";
import { ApiError, type HttpErrorCode } from "../utils/errors";
import { createLogger } from "../utils/logger";

const log = createLogger("http");

/** Message of the body answered for an unknown route. */
export const NOT_FOUND_MESSAGE = "The requested route does not exist.";

/** Message of the body answered for an unexpected error; the details stay in the server logs. */
export const INTERNAL_ERROR_MESSAGE = "An unexpected error occurred on the server.";

/**
 * Messages of the codes that Hono and its middlewares raise as an `HTTPException`, without the final period.
 *
 * The status of the exception picks the code; a status of another code, or of none, is an unexpected error.
 */
const HTTP_EXCEPTION_MESSAGES = {
  invalid_request: "The request is invalid",
  unauthenticated: "The request is not authenticated",
  forbidden: "The account is not allowed to perform this action",
  not_found: "The requested resource does not exist",
  payload_too_large: "The request body is larger than the limit of its route",
  rate_limited: "Too many requests were sent; retry later",
} as const satisfies Partial<Record<HttpErrorCode, string>>;

type HttpExceptionCode = keyof typeof HTTP_EXCEPTION_MESSAGES;

function isHttpExceptionCode(code: string): code is HttpExceptionCode {
  return Object.hasOwn(HTTP_EXCEPTION_MESSAGES, code);
}

const HTTP_EXCEPTION_CODES: readonly HttpExceptionCode[] =
  Object.keys(HTTP_EXCEPTION_MESSAGES).filter(isHttpExceptionCode);

/** Headers of the exception response that describe its own body, replaced by those of the error body. */
const BODY_HEADERS: ReadonlySet<string> = new Set(["content-length", "content-type"]);

type ValidationResult = {
  readonly success: boolean;
  readonly target: string;
  readonly error?: z.ZodError;
};

function httpExceptionCode(status: number): HttpExceptionCode | undefined {
  return HTTP_EXCEPTION_CODES.find(function hasStatus(code): boolean {
    return ERROR_CODES[code].httpStatus === status;
  });
}

function describeHttpException(code: HttpExceptionCode, error: HTTPException): string {
  const message = HTTP_EXCEPTION_MESSAGES[code];

  return error.message === "" ? `${message}.` : `${message} (${error.message}).`;
}

/** Keeps the headers a middleware set on its response, such as `www-authenticate` or `retry-after`. */
function copyExceptionHeaders(c: Context, error: HTTPException): void {
  for (const [name, value] of error.res?.headers ?? []) {
    if (!BODY_HEADERS.has(name)) {
      c.header(name, value);
    }
  }
}

function respondWithError(c: Context, code: HttpErrorCode, message: string): Response {
  const body: ErrorBody = {
    code,
    message,
  };

  return c.json(body, ERROR_CODES[code].httpStatus);
}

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
 * Global error handler: answers business errors and HTTP exceptions with their code, any other error with a logged 500.
 *
 * An `HTTPException` raised by Hono or a middleware (a body that is not JSON, a body over the limit, a missing
 * session, too many requests) gets the code of its status and keeps the headers of its response. An exception whose
 * status has no such code is an unexpected error.
 *
 * @param error - The error thrown while handling the request.
 * @param c - Context of the request.
 * @returns The error response.
 */
export function handleError(error: Error, c: Context): Response {
  if (error instanceof ApiError) {
    return respondWithError(c, error.code, error.message);
  }

  if (error instanceof HTTPException) {
    const code = httpExceptionCode(error.status);

    if (code !== undefined) {
      copyExceptionHeaders(c, error);

      return respondWithError(c, code, describeHttpException(code, error));
    }
  }

  log.error(`Unexpected error while handling ${c.req.method} ${c.req.path}.`, error);

  return respondWithError(c, "internal_error", INTERNAL_ERROR_MESSAGE);
}

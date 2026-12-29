import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { z } from "@hono/zod-openapi";
import { ERROR_CODES } from "@spendid/shared";
import type { ErrorBody, InputIssue } from "../models/error";
import { ApiError, type HttpErrorCode } from "../utils/errors";
import { createLogger } from "../utils/logger";
import { findNulCharacter } from "../utils/nul-characters";
import { matchedRoutePattern } from "../utils/route-pattern";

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

/** Status that the OpenAPI router raises for a body sent with another media type than the ones of its route. */
const UNSUPPORTED_MEDIA_TYPE_STATUS = 415;

/**
 * Statuses of an `HTTPException` that no code declares, answered with the code of a client error.
 *
 * A body that is not sent as JSON to a JSON route is an invalid request like a malformed JSON body.
 */
const HTTP_EXCEPTION_STATUS_CODES: ReadonlyMap<number, HttpExceptionCode> = new Map([
  [UNSUPPORTED_MEDIA_TYPE_STATUS, "invalid_request"],
]);

/** Message of a validated input whose text holds a NUL character, after the path of that text. */
const NUL_CHARACTER_MESSAGE = "the text holds a NUL character, which the server does not accept";

/** Issues of an invalid input that its answer describes; the others are only counted. */
const MAX_DESCRIBED_ISSUES = 10;

/** Longest description of one issue in an answer, whose path and message may repeat a part of the input. */
const MAX_ISSUE_DESCRIPTION_LENGTH = 200;

/** Headers of the exception response that describe its own body, replaced by those of the error body. */
const BODY_HEADERS: ReadonlySet<string> = new Set(["content-length", "content-type"]);

type ValidationResult = {
  readonly success: boolean;
  readonly target: string;
  readonly data?: unknown;
  readonly error?: z.ZodError;
};

function httpExceptionCode(status: number): HttpExceptionCode | undefined {
  const declared = HTTP_EXCEPTION_CODES.find(function hasStatus(code): boolean {
    return ERROR_CODES[code].httpStatus === status;
  });

  return declared ?? HTTP_EXCEPTION_STATUS_CODES.get(status);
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
  const body: ErrorBody = { code, message };

  return c.json(body, ERROR_CODES[code].httpStatus);
}

function describeIssue(target: string, issue: InputIssue): string {
  const description = `${[target, ...issue.path].join(".")}: ${issue.message}`;

  return description.length > MAX_ISSUE_DESCRIPTION_LENGTH
    ? `${description.slice(0, MAX_ISSUE_DESCRIPTION_LENGTH)}…`
    : description;
}

/** Describes the first issues of an input, so that the size of the answer does not follow that of the input. */
function describeInvalidInput(target: string, issues: readonly InputIssue[]): string {
  const descriptions = issues.slice(0, MAX_DESCRIBED_ISSUES).map((issue) => describeIssue(target, issue));
  const others = issues.length - descriptions.length;

  return `The request is invalid (${descriptions.join("; ")}${others > 0 ? `; and ${others} more` : ""}).`;
}

/**
 * Answers every request whose parameters, query, headers or body do not match the schema of its route.
 *
 * Unlike {@link handleValidation}, it does not look for a NUL character: a route whose body holds parts that it checks
 * further down, such as the payloads of the mutation batch, installs it to reject those parts alone.
 *
 * @returns A 400 response with the `invalid_request` code, or nothing when the validation succeeded.
 */
export function handleSchemaErrors(result: ValidationResult, c: Context): Response | undefined {
  if (result.success || result.error === undefined) {
    return undefined;
  }

  log.debug("The input of a request does not match the schema of its route.", {
    target: result.target,
    issues: result.error.issues.length,
  });

  return respondWithError(c, "invalid_request", describeInvalidInput(result.target, result.error.issues));
}

/**
 * Answers every request whose input does not match the schema of its route, or holds a NUL character in a text.
 *
 * Installed as the default hook of every OpenAPI router, so that validation errors share the error body and that no
 * NUL character reaches the database, which PostgreSQL would refuse and SQLite would store.
 *
 * @returns A 400 response with the `invalid_request` code, or nothing when the input is valid.
 */
export function handleValidation(result: ValidationResult, c: Context): Response | undefined {
  const invalid = handleSchemaErrors(result, c);

  if (invalid !== undefined) {
    return invalid;
  }

  const path = findNulCharacter(result.data);

  if (path === undefined) {
    return undefined;
  }

  log.debug("The input of a request holds a NUL character.", { target: result.target });

  return respondWithError(
    c,
    "invalid_request",
    describeInvalidInput(result.target, [{ path, message: NUL_CHARACTER_MESSAGE }]),
  );
}

/**
 * Answers a request that matches no route.
 *
 * @returns A 404 response with the `not_found` code.
 */
export function handleNotFound(c: Context): Response {
  return respondWithError(c, "not_found", NOT_FOUND_MESSAGE);
}

/**
 * Global error handler: answers business errors and HTTP exceptions with their code, any other error with a logged 500.
 *
 * An `HTTPException` raised by Hono or a middleware (a body that is not JSON, a body over the limit, a missing
 * session, too many requests) gets the code of its status and keeps the headers of its response. A body sent with
 * a media type its route does not accept is an invalid request. An exception whose status has no such code is an
 * unexpected error, logged with the pattern of its route, never its path, which may hold an invitation token.
 *
 * @param error - The error thrown while handling the request.
 */
export function handleError(error: Error, c: Context): Response {
  if (error instanceof ApiError) {
    log.debug("A request is refused with a business error.", { code: error.code });

    return respondWithError(c, error.code, error.message);
  }

  if (error instanceof HTTPException) {
    const code = httpExceptionCode(error.status);

    if (code !== undefined) {
      log.debug("A request is refused by a check of the framework or of a middleware.", { code, status: error.status });
      copyExceptionHeaders(c, error);

      return respondWithError(c, code, describeHttpException(code, error));
    }
  }

  log.error(`Unexpected error while handling ${c.req.method} ${matchedRoutePattern(c)}.`, error);

  return respondWithError(c, "internal_error", INTERNAL_ERROR_MESSAGE);
}

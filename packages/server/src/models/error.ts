import { z } from "@hono/zod-openapi";
import { ERROR_CODES, type ErrorCode } from "@spendid/shared";

function isErrorCode(code: string): code is ErrorCode {
  return Object.hasOwn(ERROR_CODES, code);
}

const errorCodes = Object.keys(ERROR_CODES).filter(isErrorCode);
const [firstErrorCode, ...otherErrorCodes] = errorCodes;

if (firstErrorCode === undefined) {
  throw new Error("The catalogue of error codes is empty.");
}

/** Name of the schema of the error codes in the OpenAPI document. */
export const ERROR_CODE_SCHEMA_NAME = "ErrorCode";

/** Lists each code that a status carries, as `code (status)`, in the order of the catalogue. */
function codesWithStatus(statusOf: (code: ErrorCode) => number | string | null): string {
  return errorCodes
    .flatMap((code) => {
      const status = statusOf(code);

      return status === null ? [] : [`${code} (${status})`];
    })
    .join(", ");
}

/**
 * Describes where each code of the catalogue appears and with which status.
 *
 * The generated clients carry this text, so that a code is never read without the status that carries it.
 */
function describeErrorCodes(): string {
  const httpCodes = codesWithStatus((code) => ERROR_CODES[code].httpStatus);
  const mutationCodes = codesWithStatus((code) => ERROR_CODES[code].mutationStatus);

  return (
    `Stable business code. HTTP errors (ErrorBody), with their HTTP status: ${httpCodes}. ` +
    `Mutation results (MutationResult), with their status: ${mutationCodes}.`
  );
}

export const errorCodeSchema = z
  .enum([firstErrorCode, ...otherErrorCodes])
  .openapi(ERROR_CODE_SCHEMA_NAME, { description: describeErrorCodes() });

/** Body of every error response of the server. */
export const errorBodySchema = z.object({ code: errorCodeSchema, message: z.string() }).openapi("ErrorBody");

export type ErrorBody = z.infer<typeof errorBodySchema>;

/** Part of an input that its route refuses: the keys down to it and the reason. */
export type InputIssue = {
  readonly path: readonly PropertyKey[];
  readonly message: string;
};

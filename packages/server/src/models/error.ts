import { z } from "@hono/zod-openapi";
import { ERROR_CODES, type ErrorCode } from "@spendid/shared";

function isErrorCode(code: string): code is ErrorCode {
  return Object.hasOwn(ERROR_CODES, code);
}

const [firstErrorCode, ...otherErrorCodes] = Object.keys(ERROR_CODES).filter(isErrorCode);

if (firstErrorCode === undefined) {
  throw new Error("The catalogue of error codes is empty.");
}

/** Name of the schema of the error codes in the OpenAPI document. */
export const ERROR_CODE_SCHEMA_NAME = "ErrorCode";

const errorCodeSchema = z.enum([firstErrorCode, ...otherErrorCodes]).openapi(ERROR_CODE_SCHEMA_NAME);

/** Body of every error response of the server. */
export const errorBodySchema = z
  .object({
    code: errorCodeSchema,
    message: z.string(),
  })
  .openapi("ErrorBody");

/** Body of every error response of the server. */
export type ErrorBody = z.infer<typeof errorBodySchema>;

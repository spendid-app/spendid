import { z } from "@hono/zod-openapi";
import { ERROR_CODES, type ErrorCode } from "@spendid/shared";

/** Stable error code sent in an error body, one of the shared {@link ERROR_CODES}. */
const errorCodeSchema = z.enum(Object.keys(ERROR_CODES) as [ErrorCode, ...ErrorCode[]]).openapi("ErrorCode");

/** Body of every error response of the server. */
export const errorBodySchema = z
  .object({
    code: errorCodeSchema,
    message: z.string(),
  })
  .openapi("ErrorBody");

/** Body of every error response of the server. */
export type ErrorBody = z.infer<typeof errorBodySchema>;

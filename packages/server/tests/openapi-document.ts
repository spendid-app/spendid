import { z } from "@hono/zod-openapi";

/** Subset of the OpenAPI document of `/v1/doc` that the tests read: its paths and the methods of each. */
export const documentSchema = z.object({ paths: z.record(z.string(), z.record(z.string(), z.unknown())) });

import { z } from "@hono/zod-openapi";

/** Port the server listens on when `PORT` is not set. */
export const DEFAULT_PORT = 3000;

/** Schema of the environment variables read by the server. */
const varsSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).default(DEFAULT_PORT),
});

/** Validated environment variables of the server. */
export type Vars = z.infer<typeof varsSchema>;

/**
 * Reads and validates the environment variables of the server.
 *
 * @param env - Environment to read, `process.env` by default.
 * @returns The validated variables, with their defaults applied.
 */
export function readVars(env: NodeJS.ProcessEnv = process.env): Vars {
  return varsSchema.parse(env);
}

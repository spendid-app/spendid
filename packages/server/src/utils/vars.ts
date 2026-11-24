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

/** PostgreSQL test database used when `TEST_DATABASE_URL` is not set: port 5433, name ending with `_test`. */
export const DEFAULT_TEST_DATABASE_URL = "postgres://spendid:spendid@localhost:5433/spendid_test";

/** Schema of the environment variables read by the server tests only. */
const testVarsSchema = z.object({
  TEST_DATABASE_URL: z
    .url({ protocol: /^postgres(ql)?$/ })
    .refine((url) => new URL(url).pathname.endsWith("_test"), "The test database name must end with _test.")
    .default(DEFAULT_TEST_DATABASE_URL),
});

/** Validated environment variables of the server tests. */
export type TestVars = z.infer<typeof testVarsSchema>;

/**
 * Reads and validates the environment variables of the server tests.
 *
 * @param env - Environment to read, `process.env` by default.
 * @returns The validated variables, with their defaults applied.
 */
export function readTestVars(env: NodeJS.ProcessEnv = process.env): TestVars {
  return testVarsSchema.parse(env);
}

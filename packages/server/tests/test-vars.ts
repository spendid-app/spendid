import { z } from "@hono/zod-openapi";

/** PostgreSQL test database used when `TEST_DATABASE_URL` is not set. */
export const DEFAULT_TEST_DATABASE_URL = "postgres://spendid:spendid@localhost:5433/spendid_test";

const testVarsSchema = z.object({
  TEST_DATABASE_URL: z
    .url({ protocol: /^postgres(ql)?$/ })
    .refine((url) => new URL(url).pathname.endsWith("_test"), "The test database name must end with _test.")
    .default(DEFAULT_TEST_DATABASE_URL),
  PUSH_BROWSER_TEST: z.stringbool().default(false),
  WEB_CLIENT_BROWSER_TEST: z.stringbool().default(false),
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

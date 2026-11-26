import { SECRET_KEY_MIN_BYTES } from "../src/utils/vars";

/** A `SECRET_KEY` of the smallest accepted length. */
export const SECRET_KEY = "k".repeat(SECRET_KEY_MIN_BYTES);

/** The three variables every server needs, with valid values. */
export const REQUIRED_VARS: Readonly<NodeJS.ProcessEnv> = {
  DATABASE_URL: "sqlite:///data/spendid.db",
  BASE_URL: "https://spendid.example.com",
  SECRET_KEY,
};

/**
 * Builds an environment from the required variables and others.
 *
 * @param env - Variables to add, or to replace among the required ones.
 * @returns The combined environment.
 */
export function withRequiredVars(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    ...REQUIRED_VARS,
    ...env,
  };
}

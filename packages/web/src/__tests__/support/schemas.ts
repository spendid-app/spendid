import type { z } from "zod";
import type { Translate } from "../../components/auth/schemas";

/** A translator that writes the key and its parameters, so that a test reads which message a check chose. */
export const keys: Translate = (key, named) =>
  named === undefined || Object.keys(named).length === 0 ? key : `${key} ${JSON.stringify(named)}`;

/** The message of each failing field, by its path, as a form shows them. */
export function errorsOf(schema: z.ZodType, values: unknown): Record<string, string> {
  const result = schema.safeParse(values);

  return result.success
    ? {}
    : Object.fromEntries(result.error.issues.map((issue) => [issue.path.join("."), issue.message]));
}

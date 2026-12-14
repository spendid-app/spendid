import type { FormError } from "@nuxt/ui";
import { PASSWORD_LENGTH } from "@spendid/shared";

/** Message keys of the checks that a form runs before it sends anything. */
const FIELD_ERROR_KEYS = {
  required: "auth.fields.required",
  passwordLength: "auth.fields.passwordHelp",
} as const;

/** Translates a message key, with its parameters. */
type Translate = (key: string, named?: Record<string, unknown>) => string;

/** The errors of the fields left empty, each named as its form field. */
export function missingFields(state: Record<string, string>, names: readonly string[], t: Translate): FormError[] {
  return names
    .filter((name) => (state[name] ?? "").trim() === "")
    .map((name) => ({ name, message: t(FIELD_ERROR_KEYS.required) }));
}

/** The error of a new password whose length the server would refuse. */
export function passwordLengthErrors(name: string, password: string, t: Translate): FormError[] {
  if (password.length >= PASSWORD_LENGTH.min && password.length <= PASSWORD_LENGTH.max) {
    return [];
  }

  return [
    { name, message: t(FIELD_ERROR_KEYS.passwordLength, { min: PASSWORD_LENGTH.min, max: PASSWORD_LENGTH.max }) },
  ];
}

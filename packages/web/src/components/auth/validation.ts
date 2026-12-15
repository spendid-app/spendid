import type { FormError } from "@nuxt/ui";
import { PASSWORD_LENGTH } from "@spendid/shared";

/** Message keys of the checks that a form runs before it sends anything. */
const FIELD_ERROR_KEYS = {
  required: "auth.fields.required",
  passwordRules: "auth.fields.passwordRules",
  passwordMismatch: "auth.fields.passwordMismatch",
} as const;

/** Translates a message key, with its parameters. */
type Translate = (key: string, named?: Record<string, unknown>) => string;

/** A rule that the server enforces on a new password, and whether a password meets it. */
export interface PasswordRule {
  /** Message key of the rule, in the source locale. */
  key: string;
  params: Record<string, number>;
  met: boolean;
}

/** Every rule that the server enforces on a new password: its length only, with no composition rule. */
export function passwordRules(password: string): PasswordRule[] {
  return [
    {
      key: "auth.passwordRules.minLength",
      params: { count: PASSWORD_LENGTH.min },
      met: password.length >= PASSWORD_LENGTH.min,
    },
    {
      key: "auth.passwordRules.maxLength",
      params: { count: PASSWORD_LENGTH.max },
      met: password.length <= PASSWORD_LENGTH.max,
    },
  ];
}

/** The errors of the fields left empty, each named as its form field. */
export function missingFields(state: Record<string, string>, names: readonly string[], t: Translate): FormError[] {
  return names
    .filter((name) => (state[name] ?? "").trim() === "")
    .map((name) => ({ name, message: t(FIELD_ERROR_KEYS.required) }));
}

/** The error of a new password that breaks a rule of the server. */
export function passwordRuleErrors(name: string, password: string, t: Translate): FormError[] {
  return passwordRules(password).every((rule) => rule.met)
    ? []
    : [{ name, message: t(FIELD_ERROR_KEYS.passwordRules) }];
}

/** The error of a confirmation that differs from the new password; it is checked here only and never sent. */
export function confirmationErrors(name: string, password: string, confirmation: string, t: Translate): FormError[] {
  return confirmation === password ? [] : [{ name, message: t(FIELD_ERROR_KEYS.passwordMismatch) }];
}

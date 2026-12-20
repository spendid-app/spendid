import { DISPLAY_NAME_LENGTH, PASSWORD_LENGTH } from "@spendid/shared";
import { describe, expect, test } from "vitest";
import type { z } from "zod";
import {
  forgotPasswordSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
  type Translate,
} from "../../components/auth/schemas";

/** A translator that writes the key and its parameters, so that a test reads which message a check chose. */
const keys: Translate = (key, named) => (named === undefined ? key : `${key} ${JSON.stringify(named)}`);

const PASSWORD = "a long enough password";

const PASSWORD_LENGTH_MESSAGE = `auth.fields.passwordHelp ${JSON.stringify({ min: PASSWORD_LENGTH.min, max: PASSWORD_LENGTH.max })}`;

/** The message of each failing field, by its path, as the form shows them. */
function errorsOf(schema: z.ZodType, values: unknown): Record<string, string> {
  const result = schema.safeParse(values);

  if (result.success) {
    return {};
  }

  return Object.fromEntries(result.error.issues.map((issue) => [issue.path.join("."), issue.message]));
}

describe("signInSchema", () => {
  test("asks for every field", () => {
    expect(errorsOf(signInSchema(keys), { email: " ", password: "" })).toEqual({
      email: "auth.fields.required",
      password: "auth.fields.required",
    });
  });

  test("refuses an address that is not one, and trims a valid one", () => {
    expect(errorsOf(signInSchema(keys), { email: "ana", password: "x" })).toEqual({
      email: "auth.fields.invalidEmail",
    });
    expect(signInSchema(keys).parse({ email: " ana@example.org ", password: "x" })).toEqual({
      email: "ana@example.org",
      password: "x",
    });
  });

  test("translates a message when a check fails, in the language of that moment", () => {
    let language = "en";
    const translate: Translate = (key) => `${language}:${key}`;
    const schema = signInSchema(translate);

    expect(errorsOf(schema, { email: "", password: "x" })["email"]).toBe("en:auth.fields.required");
    language = "fr";
    expect(errorsOf(schema, { email: "", password: "x" })["email"]).toBe("fr:auth.fields.required");
  });
});

describe("signUpSchema", () => {
  const valid = {
    name: " Ana ",
    email: "ana@example.org",
    password: PASSWORD,
    passwordConfirmation: PASSWORD,
    registrationCode: "",
  };

  test("accepts an open sign-up without a code", () => {
    expect(signUpSchema(keys, false).parse(valid)).toMatchObject({ name: "Ana", email: "ana@example.org" });
  });

  test("asks for the code on an instance that registers by invitation", () => {
    expect(errorsOf(signUpSchema(keys, true), valid)).toEqual({ registrationCode: "auth.fields.required" });
    expect(signUpSchema(keys, true).parse({ ...valid, registrationCode: " code " }).registrationCode).toBe("code");
  });

  test("bounds the password by PASSWORD_LENGTH", () => {
    const tooShort = "x".repeat(PASSWORD_LENGTH.min - 1);
    const tooLong = "x".repeat(PASSWORD_LENGTH.max + 1);

    expect(
      errorsOf(signUpSchema(keys, false), { ...valid, password: tooShort, passwordConfirmation: tooShort }),
    ).toEqual({ password: PASSWORD_LENGTH_MESSAGE });
    expect(errorsOf(signUpSchema(keys, false), { ...valid, password: tooLong, passwordConfirmation: tooLong })).toEqual(
      {
        password: PASSWORD_LENGTH_MESSAGE,
      },
    );
  });

  test("bounds the display name by DISPLAY_NAME_LENGTH", () => {
    expect(errorsOf(signUpSchema(keys, false), { ...valid, name: "x".repeat(DISPLAY_NAME_LENGTH.max + 1) })).toEqual({
      name: `auth.fields.nameTooLong ${JSON.stringify({ max: DISPLAY_NAME_LENGTH.max })}`,
    });
  });

  test("refuses a confirmation that differs, even while another field is invalid", () => {
    expect(errorsOf(signUpSchema(keys, false), { ...valid, name: "", passwordConfirmation: `${PASSWORD}!` })).toEqual({
      name: "auth.fields.required",
      passwordConfirmation: "auth.fields.passwordMismatch",
    });
  });
});

describe("forgotPasswordSchema", () => {
  test("asks for a valid address", () => {
    expect(errorsOf(forgotPasswordSchema(keys), { email: "" })).toEqual({ email: "auth.fields.required" });
    expect(errorsOf(forgotPasswordSchema(keys), { email: "ana@" })).toEqual({ email: "auth.fields.invalidEmail" });
  });
});

describe("resetPasswordSchema", () => {
  test("bounds the new password and checks its confirmation", () => {
    expect(errorsOf(resetPasswordSchema(keys), { newPassword: "short", newPasswordConfirmation: "other" })).toEqual({
      newPassword: PASSWORD_LENGTH_MESSAGE,
      newPasswordConfirmation: "auth.fields.passwordMismatch",
    });
    expect(
      resetPasswordSchema(keys).safeParse({ newPassword: PASSWORD, newPasswordConfirmation: PASSWORD }).success,
    ).toBe(true);
  });
});

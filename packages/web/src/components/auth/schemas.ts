import { DISPLAY_NAME_LENGTH, PASSWORD_LENGTH } from "@spendid/shared";
import { z } from "zod";

/** Translates a message key of the source locale, with its parameters. */
export type Translate = (key: string, named?: Record<string, unknown>) => string;

/** Message keys of the errors that the forms show before they send anything. */
const ERROR_KEYS = {
  required: "auth.fields.required",
  invalidEmail: "auth.fields.invalidEmail",
  nameTooLong: "auth.fields.nameTooLong",
  passwordLength: "auth.fields.passwordHelp",
  passwordMismatch: "auth.fields.passwordMismatch",
} as const;

/** An address: trimmed, then checked. */
type EmailField = z.ZodPipe<z.ZodString, z.ZodEmail>;

/** Fields that the forms share. */
interface AuthFields {
  email: EmailField;
  currentPassword: z.ZodString;
  newPassword: z.ZodString;
  confirmation: z.ZodString;
  name: z.ZodString;
  registrationCode: z.ZodString;
}

type SignInSchema = z.ZodObject<{ email: EmailField; password: z.ZodString }>;

type SignUpSchema = z.ZodObject<{
  name: z.ZodString;
  email: EmailField;
  password: z.ZodString;
  passwordConfirmation: z.ZodString;
  registrationCode: z.ZodString;
}>;

type ForgotPasswordSchema = z.ZodObject<{ email: EmailField }>;

type ResetPasswordSchema = z.ZodObject<{ newPassword: z.ZodString; newPasswordConfirmation: z.ZodString }>;

type DisplayNameSchema = z.ZodObject<{ name: z.ZodString }>;

type PasswordChangeSchema = z.ZodObject<{
  currentPassword: z.ZodString;
  newPassword: z.ZodString;
  newPasswordConfirmation: z.ZodString;
}>;

/**
 * The fields that the forms share.
 *
 * Their messages are translated when a check fails, so that a change of language applies to the next one.
 */
function fields(t: Translate): AuthFields {
  const required = (): string => t(ERROR_KEYS.required);
  const passwordLength = (): string =>
    t(ERROR_KEYS.passwordLength, { min: PASSWORD_LENGTH.min, max: PASSWORD_LENGTH.max });

  return {
    email: z
      .string()
      .trim()
      .min(1, { error: required })
      .pipe(z.email({ error: () => t(ERROR_KEYS.invalidEmail) })),
    currentPassword: z.string().min(1, { error: required }),
    newPassword: z
      .string()
      .min(PASSWORD_LENGTH.min, { error: passwordLength })
      .max(PASSWORD_LENGTH.max, { error: passwordLength }),
    confirmation: z.string(),
    name: z
      .string()
      .trim()
      .min(DISPLAY_NAME_LENGTH.min, { error: required })
      .max(DISPLAY_NAME_LENGTH.max, { error: () => t(ERROR_KEYS.nameTooLong, { max: DISPLAY_NAME_LENGTH.max }) }),
    registrationCode: z.string().trim().min(1, { error: required }),
  };
}

/**
 * Adds to a form the check that its confirmation repeats its new password; the page never sends the confirmation.
 *
 * The check runs once both fields are strings, even while another field is invalid, so that every error shows at once.
 */
function withConfirmation<S extends z.ZodObject>(schema: S, password: string, confirmation: string, t: Translate): S {
  return schema.refine((values: Record<string, unknown>) => values[password] === values[confirmation], {
    path: [confirmation],
    error: () => t(ERROR_KEYS.passwordMismatch),
    when: (payload) => {
      const values: unknown = payload.value;

      return (
        typeof values === "object" &&
        values !== null &&
        typeof Reflect.get(values, password) === "string" &&
        typeof Reflect.get(values, confirmation) === "string"
      );
    },
  });
}

/** The sign-in form: an address and the current password. */
export function signInSchema(t: Translate): SignInSchema {
  const { email, currentPassword } = fields(t);

  return z.object({ email, password: currentPassword });
}

/**
 * The sign-up form, with the registration code only on an instance that asks for one.
 *
 * @param needsCode - Whether the instance registers by invitation; otherwise the code is optional, kept when given.
 */
export function signUpSchema(t: Translate, needsCode: boolean): SignUpSchema {
  const { email, newPassword, confirmation, name, registrationCode } = fields(t);
  const form = z.object({
    name,
    email,
    password: newPassword,
    passwordConfirmation: confirmation,
    registrationCode: needsCode ? registrationCode : z.string().trim(),
  });

  return withConfirmation(form, "password", "passwordConfirmation", t);
}

/** The form that asks for a reset link: the address of the account. */
export function forgotPasswordSchema(t: Translate): ForgotPasswordSchema {
  const { email } = fields(t);

  return z.object({ email });
}

/** The form that sets a new password from a reset link. */
export function resetPasswordSchema(t: Translate): ResetPasswordSchema {
  const { newPassword, confirmation } = fields(t);

  return withConfirmation(
    z.object({ newPassword, newPasswordConfirmation: confirmation }),
    "newPassword",
    "newPasswordConfirmation",
    t,
  );
}

/** The form that changes the display name of the account. */
export function displayNameSchema(t: Translate): DisplayNameSchema {
  const { name } = fields(t);

  return z.object({ name });
}

/** The form that changes the password of the signed-in account. */
export function passwordChangeSchema(t: Translate): PasswordChangeSchema {
  const { currentPassword, newPassword, confirmation } = fields(t);

  return withConfirmation(
    z.object({ currentPassword, newPassword, newPasswordConfirmation: confirmation }),
    "newPassword",
    "newPasswordConfirmation",
    t,
  );
}

/** Values of the sign-in form, as the user types them and as its schema parses them. */
export type SignInForm = z.input<SignInSchema>;
export type SignInValues = z.output<SignInSchema>;

/** Values of the sign-up form. */
export type SignUpForm = z.input<SignUpSchema>;
export type SignUpValues = z.output<SignUpSchema>;

/** Values of the form that asks for a reset link. */
export type ForgotPasswordForm = z.input<ForgotPasswordSchema>;
export type ForgotPasswordValues = z.output<ForgotPasswordSchema>;

/** Values of the form that sets a new password. */
export type ResetPasswordForm = z.input<ResetPasswordSchema>;
export type ResetPasswordValues = z.output<ResetPasswordSchema>;

/** Values of the form that changes the display name. */
export type DisplayNameForm = z.input<DisplayNameSchema>;
export type DisplayNameValues = z.output<DisplayNameSchema>;

/** Values of the form that changes the password. */
export type PasswordChangeForm = z.input<PasswordChangeSchema>;
export type PasswordChangeValues = z.output<PasswordChangeSchema>;

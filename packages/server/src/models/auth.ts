import { z } from "@hono/zod-openapi";
import { DISPLAY_NAME_LENGTH, PASSWORD_LENGTH } from "@spendid/shared";
import { BASE_ERROR_CODES } from "better-auth";
import { errorCodeSchema } from "./error";
import { LOCALE_MAX_LENGTH } from "./users";

const [firstAuthCode, ...otherAuthCodes] = Object.keys(BASE_ERROR_CODES);

if (firstAuthCode === undefined) {
  throw new Error("The catalogue of error codes of better-auth is empty.");
}

/** Codes with which better-auth names its own refusals, in upper case unlike the codes of spendid. */
const authLibraryCodeSchema = z.enum([firstAuthCode, ...otherAuthCodes]).openapi("AuthErrorCode", {
  description: "Code with which the authentication library of the server names a refusal.",
});

/**
 * Body of an error of an authentication route.
 *
 * The server's own checks (registration, origin, limits) answer a code of `ErrorCode`, the authentication library
 * one of `AuthErrorCode`.
 */
export const authErrorBodySchema = z
  .object({ code: z.union([errorCodeSchema, authLibraryCodeSchema]), message: z.string() })
  .openapi("AuthErrorBody");

const passwordSchema = z.string().min(PASSWORD_LENGTH.min).max(PASSWORD_LENGTH.max);

export const signInSchema = z
  .object({
    email: z.email(),
    // Not bounded: a password set before a change of the bounds still signs in.
    password: z.string(),
  })
  .openapi("SignIn");

const confirmationPageSchema = z
  .string()
  .optional()
  .openapi({
    description:
      "Page of an allowed origin that the link of the e-mail opens: once the address is confirmed, or with an error in " +
      "its query when the link is no longer valid.",
  });

export const signUpRequestSchema = z
  .object({
    name: z.string().min(DISPLAY_NAME_LENGTH.min).max(DISPLAY_NAME_LENGTH.max).openapi({
      description: "Display name of the account, trimmed by the server.",
    }),
    email: z.email(),
    password: passwordSchema,
    locale: z.string().max(LOCALE_MAX_LENGTH).optional().openapi({
      description: "BCP 47 tag of the language of the account, en-US by default.",
    }),
    registrationCode: z.string().optional().openapi({
      description: "INVITE_CODE of the instance or token of a group invitation link, when registration is by invite.",
    }),
    callbackURL: confirmationPageSchema,
  })
  .openapi("SignUp");

export const passwordResetRequestSchema = z
  .object({
    email: z.email(),
    redirectTo: z.url().optional().openapi({
      description: "Page of an allowed origin that the link of the e-mail opens, with the token in its query.",
    }),
  })
  .openapi("PasswordResetRequest");

export const passwordResetSchema = z
  .object({
    token: z.string().min(1).openapi({ description: "Token that the reset link carried." }),
    newPassword: passwordSchema,
  })
  .openapi("PasswordReset");

/** Session opened by a sign-in; the account itself is read from `GET /v1/users/me`. */
export const sessionTokenSchema = z
  .object({
    token: z.string().openapi({ description: "Token of the session, also in the set-auth-token header." }),
  })
  .openapi("SessionToken");

export const signUpResultSchema = z
  .object({
    token: z.string().nullable().openapi({
      description: "Token of the new session, or null while the account must confirm its address first.",
    }),
  })
  .openapi("SignUpResult");

export const signOutResultSchema = z.object({ success: z.boolean() }).openapi("SignOutResult");

export const authStatusSchema = z.object({ status: z.boolean() }).openapi("AuthStatus");

export const passwordChangeSchema = z
  .object({
    // Not bounded, as at sign-in.
    currentPassword: z.string(),
    newPassword: passwordSchema,
  })
  .openapi("PasswordChange");

export const verificationRequestSchema = z
  .object({
    email: z.email(),
    callbackURL: confirmationPageSchema,
  })
  .openapi("VerificationRequest");

export const sessionRevocationSchema = z
  .object({ token: z.string().openapi({ description: "Token of the session to end, as the list gives it." }) })
  .openapi("SessionRevocation");

export const authSessionSchema = z
  .object({
    id: z.string(),
    token: z.string().openapi({ description: "Token that names the session, to end it." }),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime().openapi({ description: "When the session was last extended." }),
    expiresAt: z.iso.datetime(),
    ipAddress: z.string().nullish(),
    userAgent: z.string().nullish(),
  })
  .openapi("AuthSession");

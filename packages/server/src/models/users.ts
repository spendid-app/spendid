import { z } from "@hono/zod-openapi";
import { DISPLAY_NAME_LENGTH } from "@spendid/shared";
import { API_PREFIX } from "../utils/openapi";

/** Longest BCP 47 tag accepted as a language, well above any tag a client ships. */
const LOCALE_MAX_LENGTH = 35;

function isLocaleTag(tag: string): boolean {
  try {
    return Intl.getCanonicalLocales(tag).length === 1;
  } catch {
    return false;
  }
}

const displayNameSchema = z
  .string()
  .trim()
  .min(DISPLAY_NAME_LENGTH.min, `The display name must have at least ${DISPLAY_NAME_LENGTH.min} character.`)
  .max(DISPLAY_NAME_LENGTH.max, `The display name must have at most ${DISPLAY_NAME_LENGTH.max} characters.`);

const localeSchema = z
  .string()
  .max(LOCALE_MAX_LENGTH, `The locale must have at most ${LOCALE_MAX_LENGTH} characters.`)
  .refine(isLocaleTag, "The locale must be a BCP 47 language tag such as en-US.")
  .transform((tag) => Intl.getCanonicalLocales(tag)[0] ?? tag);

/** Profile of the signed-in account, outside any group. */
export const userSchema = z
  .object({
    id: z.uuid(),
    displayName: z.string().min(DISPLAY_NAME_LENGTH.min).max(DISPLAY_NAME_LENGTH.max),
    locale: z.string(),
    /** Path of the profile photo on the server; `null` without one, when clients show initials instead. */
    avatarUrl: z.string().nullable(),
  })
  .openapi("User");

/** Profile of the signed-in account, outside any group. */
export type User = z.infer<typeof userSchema>;

/** Account whose profile photo a download asks for. */
export const avatarParamsSchema = z.object({ userId: z.uuid() });

/**
 * Builds the path of the profile photo of an account, under the versioned API.
 *
 * @param userId - Account whose photo is served.
 */
export function avatarPath(userId: string): string {
  return `${API_PREFIX}/users/${userId}/avatar`;
}

/** Change of the profile: at least one of the display name and the language. */
export const userUpdateSchema = z
  .object({
    displayName: displayNameSchema.optional(),
    locale: localeSchema.optional(),
  })
  .refine((update) => update.displayName !== undefined || update.locale !== undefined, {
    error: "The update must change the display name or the locale.",
  })
  .openapi("UserUpdate");

/** Change of the profile: at least one of the display name and the language. */
export type UserUpdate = z.infer<typeof userUpdateSchema>;

/**
 * Fields of a sign-up that spendid checks before better-auth creates the account.
 *
 * The registration code is an `INVITE_CODE` or the token of a group invitation link, needed when registration is by
 * invitation.
 */
export const signUpSchema = z.object({
  name: displayNameSchema,
  locale: localeSchema.optional(),
  registrationCode: z.string().optional(),
});

/** Fields of a sign-up that spendid checks before better-auth creates the account. */
export type SignUp = z.infer<typeof signUpSchema>;

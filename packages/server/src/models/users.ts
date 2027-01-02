import { z } from "@hono/zod-openapi";
import { DISPLAY_NAME_LENGTH } from "@spendid/shared";
import { API_PREFIX } from "../utils/openapi";
import { trimmedTextSchema } from "./fields";

/** Longest BCP 47 tag accepted as a language, well above any tag a client ships. */
export const LOCALE_MAX_LENGTH = 35;

/** Control characters and the Unicode line and paragraph separators, which would break a text into several lines. */
const CONTROL_OR_LINE_BREAK = /[\p{Cc}\p{Zl}\p{Zp}]/u;

function isLocaleTag(tag: string): boolean {
  try {
    return Intl.getCanonicalLocales(tag).length === 1;
  } catch {
    return false;
  }
}

const displayNameSchema = trimmedTextSchema("display name", DISPLAY_NAME_LENGTH).refine(
  (name) => !CONTROL_OR_LINE_BREAK.test(name),
  "The display name must not hold a control character or a line break.",
);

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
    /** Address the account signs in with; only the account itself reads its profile. */
    email: z.string(),
    /** Path of the profile photo, another one for each photo; `null` without one, when clients show initials. */
    avatarUrl: z.string().nullable(),
  })
  .openapi("User");

export type User = z.infer<typeof userSchema>;

/** Account whose profile photo a download asks for. */
export const avatarParamsSchema = z.object({ userId: z.uuid() });

/** Builds the path of the profile photo of an account, under the versioned API. */
export function avatarPath(userId: string): string {
  return `${API_PREFIX}/users/${userId}/avatar`;
}

const AVATAR_VERSION_ALGORITHM = "sha256";

/** Enough to tell the photos of one account apart. */
const AVATAR_VERSION_LENGTH = 16;

/**
 * Builds the address of the profile photo that an account has now, which changes with the photo.
 *
 * A page does not load again an image whose address stays the same. The version is a digest: it tells nothing of the
 * key of the file, and the download ignores it.
 *
 * @param key - Key of the stored file; `null` without a photo.
 * @returns The path of the photo with its version, or `null` without a photo.
 */
export function avatarUrlOf(userId: string, key: string | null): string | null {
  if (key === null) {
    return null;
  }

  const version = new Bun.CryptoHasher(AVATAR_VERSION_ALGORITHM).update(key).digest("hex");

  return `${avatarPath(userId)}?version=${version.slice(0, AVATAR_VERSION_LENGTH)}`;
}

/** Change of the profile: at least one of the display name and the language. */
export const userUpdateSchema = z
  .strictObject({ displayName: displayNameSchema.optional(), locale: localeSchema.optional() })
  .refine((update) => update.displayName !== undefined || update.locale !== undefined, {
    error: "The update must change the display name or the locale.",
  })
  .openapi("UserUpdate");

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
  /** Refused: better-auth would store it, and spendid never reads it. */
  image: z.undefined({ error: "A sign-up must not give an image." }).optional(),
});

export type SignUp = z.infer<typeof signUpSchema>;

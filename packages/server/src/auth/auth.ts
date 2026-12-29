import { betterAuth } from "better-auth";
import type { Auth, BetterAuthOptions, User } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { bearer } from "better-auth/plugins/bearer";
import { PASSWORD_LENGTH } from "@spendid/shared";
import type { Kysely } from "kysely";
import type { OpenDatabase } from "../db/database";
import type { Database } from "../db/schema";
import type { Mailer } from "../mail/mailer";
import { signUpSchema } from "../models/users";
import type { SignUp } from "../models/users";
import { sendPasswordResetEmail, sendVerificationEmail } from "../services/accounts/emails";
import type { EmailRecipient } from "../services/accounts/emails";
import { checkRegistration } from "../services/accounts/registration";
import type { RegistrationPolicy } from "../services/accounts/registration";
import { cancelAccountDeletion } from "../services/accounts/users";
import type { AccountWriter } from "../services/accounts/users";
import { FORWARDED_FOR_HEADER } from "../utils/client-ip";
import { ApiError } from "../utils/errors";
import { SOURCE_LOCALE } from "../utils/i18n";
import { createLogger } from "../utils/logger";
import type { ScopedLogger } from "../utils/logger";
import { findNulCharacter } from "../utils/nul-characters";
import { MS_PER_DAY, MS_PER_SECOND } from "../utils/time";
import { AUTH_PREFIX, CHANGE_PASSWORD_PATH, SIGN_IN_PATH, SIGN_UP_PATH, VERIFY_PASSWORD_PATH } from "./paths";

const log = createLogger("auth");

/**
 * Routes of better-auth that are not served.
 *
 * The first three would change a profile or an account outside the rules of spendid. `/verify-password` would let a
 * stolen session guess the password of its account, and no client needs it: a password change carries the current
 * password, and the deletion of an account asks for none. `/unlink-account` removes a sign-in method, and an account
 * of spendid has only its password.
 */
const DISABLED_PATHS = ["/update-user", "/change-email", "/delete-user", "/unlink-account", VERIFY_PASSWORD_PATH];

/** Seconds in one day, the unit of the lifetime of a session. */
const SECONDS_PER_DAY = MS_PER_DAY / MS_PER_SECOND;

/** Days a session lasts after it was last extended: a device unused for that long signs in again. */
export const SESSION_LIFETIME_DAYS = 90;

/** Days after which a session that is used again is extended, so that its lifetime slides with use. */
const SESSION_EXTENSION_AGE_DAYS = 1;

/**
 * Age, in seconds, past which better-auth no longer counts a session as fresh: never, with 0.
 *
 * better-auth asks for a fresh session to list the sessions of an account, which a device signed in weeks ago must
 * do to revoke another one. The routes it also guards that way, the deletion and the unlinking of an account, are not
 * served.
 */
const SESSION_FRESH_AGE_SECONDS = 0;

/**
 * Lowest level of better-auth's own logs that reach the server logs.
 *
 * Its `info` lines name the e-mail address of a sign-up attempt, which stays out of the logs.
 */
const AUTH_LOG_LEVEL = "warn";

/**
 * Tables and columns of better-auth, mapped onto those of the migrations: snake_case, `name` stored as `display_name`.
 *
 * The migrations hold the schema; better-auth never creates or changes a table.
 */
export const AUTH_SCHEMA_OPTIONS = {
  user: {
    modelName: "users",
    fields: { name: "display_name", emailVerified: "email_verified", createdAt: "created_at", updatedAt: "updated_at" },
    additionalFields: {
      locale: { type: "string", required: true, defaultValue: SOURCE_LOCALE, fieldName: "locale" },
      avatarKey: { type: "string", required: false, input: false, fieldName: "avatar_key" },
      deletionRequestedAt: {
        type: "number",
        bigint: true,
        required: false,
        input: false,
        fieldName: "deletion_requested_at",
      },
    },
  },
  session: {
    fields: {
      userId: "user_id",
      expiresAt: "expires_at",
      createdAt: "created_at",
      updatedAt: "updated_at",
      ipAddress: "ip_address",
      userAgent: "user_agent",
    },
  },
  account: {
    fields: {
      accountId: "account_id",
      providerId: "provider_id",
      userId: "user_id",
      accessToken: "access_token",
      refreshToken: "refresh_token",
      idToken: "id_token",
      accessTokenExpiresAt: "access_token_expires_at",
      refreshTokenExpiresAt: "refresh_token_expires_at",
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  },
  verification: {
    fields: { expiresAt: "expires_at", createdAt: "created_at", updatedAt: "updated_at" },
  },
  advanced: { database: { generateId: (): string => Bun.randomUUIDv7() } },
  telemetry: { enabled: false },
} satisfies BetterAuthOptions;

/** Settings of authentication, read from the environment variables. */
export type AuthSettings = {
  /** Public URL of the instance, `BASE_URL`; better-auth serves its routes under {@link AUTH_PREFIX} of it. */
  readonly baseUrl: string;
  /** Secret that signs the session tokens, `SECRET_KEY`. */
  readonly secret: string;
  /** Origins allowed to send a write with the session cookie and to receive the links of the e-mails. */
  readonly allowedOrigins: readonly string[];
  readonly registration: RegistrationPolicy;
  /** Whether `X-Forwarded-For` gives the address of the client, behind a trusted reverse proxy. */
  readonly trustProxy: boolean;
  /** Sends the verification and reset e-mails; without one, e-mails are neither verified nor sent. */
  readonly mailer?: Mailer | undefined;
};

/**
 * Told, with the account of the session, after the commit of each deletion of a session by better-auth.
 *
 * better-auth deletes a session on a sign-out, a revocation, a password change or reset, and once it finds it expired.
 * Of a deletion of many sessions it tells only the first rows it reads, a hundred by default: the listener must look
 * at every session of the account, not only at the one it is told of.
 */
export type SessionEndListener = (userId: string) => Promise<void>;

/** better-auth instance of the server, with the session check and the writes spendid needs from it. */
export type ServerAuth = {
  readonly auth: Auth;
  /** Writes the columns of an account that better-auth owns. */
  readonly writeAccount: AccountWriter;
};

/**
 * Whether the browsers reach the instance over HTTPS, so that its session cookie can be `Secure`.
 *
 * A browser drops a `Secure` cookie received over plain HTTP, except on localhost: nobody could sign in on a private
 * network.
 */
function isServedOverHttps(baseUrl: string): boolean {
  return new URL(baseUrl).protocol === "https:";
}

function writeAuthLog(logger: ScopedLogger, level: string, message: string, args: readonly unknown[]): void {
  const sentence = message.endsWith(".") ? message : `${message}.`;

  if (level === "error") {
    logger.error(`better-auth: ${sentence}`, args[0]);
  } else {
    logger.warning(`better-auth: ${sentence}`);
  }
}

/** Link of an e-mail that better-auth builds, with the account it goes to. */
type AuthEmailData = {
  readonly user: User;
  readonly url: string;
};

type EmailSender = (mailer: Mailer, recipient: EmailRecipient, url: string) => Promise<void>;

function recipientOf(user: User): EmailRecipient {
  return {
    email: user.email,
    locale: "locale" in user && typeof user.locale === "string" ? user.locale : SOURCE_LOCALE,
  };
}

/**
 * Sends the e-mails of better-auth in the background, and logs those that could not be sent.
 *
 * better-auth asks for an e-mail only when the address has an account: an answer that waited for the SMTP server, or
 * failed with it, would tell so.
 */
function sendWith(mailer: Mailer, send: EmailSender): (data: AuthEmailData) => Promise<void> {
  return async function sendAuthEmail({ user, url }): Promise<void> {
    send(mailer, recipientOf(user), url).catch((error: unknown) => {
      log.error("An e-mail could not be sent.", error);
    });
  };
}

function parseSignUp(body: unknown): SignUp {
  // The whole body, since better-auth also stores or reads fields that the schema leaves out.
  if (findNulCharacter(body) !== undefined) {
    throw new ApiError("invalid_request", "The sign-up must not hold a NUL character.");
  }

  const result = signUpSchema.safeParse(body);

  if (!result.success) {
    const issues = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);

    throw new ApiError("invalid_request", `The sign-up is invalid (${issues.join("; ")}).`);
  }

  return result.data;
}

/**
 * Counts a request against the limit of the account its body names, and throws once that account is over it.
 *
 * Given the path of the endpoint and the body as better-auth parsed it, before any check of its own.
 */
export type AccountLimitCheck = (path: string, body: unknown) => void;

type AuthHook = NonNullable<NonNullable<BetterAuthOptions["hooks"]>["before"]>;

/** Body of a sign-up as better-auth reads it, once spendid has checked it. */
type SignUpBody = {
  readonly name: string;
  readonly locale?: string;
};

async function prepareSignUp(
  db: Kysely<Database>,
  registration: RegistrationPolicy,
  body: unknown,
): Promise<SignUpBody> {
  const signUp = parseSignUp(body);

  await checkRegistration(db, registration, signUp.registrationCode);

  return { name: signUp.name, ...(signUp.locale === undefined ? {} : { locale: signUp.locale }) };
}

/**
 * Runs the checks of spendid on a request before better-auth handles it.
 *
 * Limits the requests of an account, checks a sign-up and makes every password change revoke the other sessions.
 */
function beforeAuthHook(
  db: Kysely<Database>,
  registration: RegistrationPolicy,
  limitAccount: AccountLimitCheck,
): AuthHook {
  return createAuthMiddleware(async (ctx) => {
    limitAccount(ctx.path, ctx.body);

    if (ctx.path === SIGN_UP_PATH) {
      return { context: { body: await prepareSignUp(db, registration, ctx.body) } };
    }

    if (ctx.path === CHANGE_PASSWORD_PATH) {
      log.debug("A password change revokes the other sessions of its account.");

      return { context: { body: { revokeOtherSessions: true } } };
    }

    return undefined;
  });
}

/** Cancels the pending deletion of an account that signs in. */
function afterAuthHook(db: Kysely<Database>): AuthHook {
  return createAuthMiddleware(async (ctx) => {
    const signedIn = ctx.path === SIGN_IN_PATH ? ctx.context.newSession : null;

    if (signedIn !== null && (await cancelAccountDeletion(db, signedIn.user.id))) {
      log.info("A sign-in cancelled the pending deletion of an account.", { userId: signedIn.user.id });
    }
  });
}

function emailOptions(mailer: Mailer | undefined): Pick<BetterAuthOptions, "emailAndPassword" | "emailVerification"> {
  const passwordRules = {
    enabled: true,
    minPasswordLength: PASSWORD_LENGTH.min,
    maxPasswordLength: PASSWORD_LENGTH.max,
    revokeSessionsOnPasswordReset: true,
  };

  if (mailer === undefined) {
    return { emailAndPassword: passwordRules };
  }

  return {
    emailAndPassword: {
      ...passwordRules,
      requireEmailVerification: true,
      sendResetPassword: sendWith(mailer, sendPasswordResetEmail),
    },
    emailVerification: { sendOnSignUp: true, sendVerificationEmail: sendWith(mailer, sendVerificationEmail) },
  };
}

/**
 * Creates the better-auth instance of the server, on the server's own Kysely instance.
 *
 * Accounts sign up and sign in with an e-mail and a password. The web gets an `HttpOnly`, `SameSite=Lax` session
 * cookie, `Secure` when the instance is served over HTTPS, the mobile app the same session as a bearer token
 * (`set-auth-token` header). Each sign-in opens a session of its own; changing the password always revokes the other
 * sessions, and a password reset revokes all of them. A session lasts {@link SESSION_LIFETIME_DAYS} days, extended each
 * day it is used; each one that better-auth deletes is told to `onSessionEnd`. A sign-up must pass the registration
 * policy, and a sign-in cancels a pending deletion of the account.
 * Errors of spendid's checks (registration, sign-up fields) are thrown out of better-auth's handler, so that the
 * error handler of the server answers them with the error body.
 *
 * @param database - Open database, shared with the rest of the server.
 * @param onSessionEnd - Told of the account of each session deleted, once its deletion is committed.
 * @param limitAccount - Run on every request before anything else; what it throws refuses the request.
 * @returns The instance and the writes of the account columns better-auth owns.
 */
export function createAuth(
  database: OpenDatabase<Database>,
  settings: AuthSettings,
  onSessionEnd: SessionEndListener,
  limitAccount: AccountLimitCheck,
): ServerAuth {
  const { db } = database;
  const options: BetterAuthOptions = {
    ...AUTH_SCHEMA_OPTIONS,
    ...emailOptions(settings.mailer),
    appName: "spendid",
    baseURL: settings.baseUrl,
    basePath: AUTH_PREFIX,
    secret: settings.secret,
    session: {
      ...AUTH_SCHEMA_OPTIONS.session,
      expiresIn: SESSION_LIFETIME_DAYS * SECONDS_PER_DAY,
      updateAge: SESSION_EXTENSION_AGE_DAYS * SECONDS_PER_DAY,
      freshAge: SESSION_FRESH_AGE_SECONDS,
    },
    // The identifier holds the token of a password reset: whoever reads the database or a backup must not get it.
    verification: { ...AUTH_SCHEMA_OPTIONS.verification, storeIdentifier: "hashed" },
    databaseHooks: {
      session: {
        delete: {
          after: async (session) => {
            await onSessionEnd(session.userId);
          },
        },
      },
    },
    trustedOrigins: [...settings.allowedOrigins],
    database: { db, type: database.kind, transaction: true },
    disabledPaths: DISABLED_PATHS,
    rateLimit: { enabled: false },
    plugins: [bearer({ requireSignature: true })],
    advanced: {
      ...AUTH_SCHEMA_OPTIONS.advanced,
      useSecureCookies: isServedOverHttps(settings.baseUrl),
      // better-auth skips this check under NODE_ENV=test: the pages that its e-mails open are checked everywhere.
      disableOriginCheck: false,
      ipAddress: settings.trustProxy ? { ipAddressHeaders: [FORWARDED_FOR_HEADER] } : { disableIpTracking: true },
    },
    onAPIError: { throw: true },
    logger: {
      level: AUTH_LOG_LEVEL,
      log: (level, message, ...args) => {
        writeAuthLog(log, level, message, args);
      },
    },
    hooks: { before: beforeAuthHook(db, settings.registration, limitAccount), after: afterAuthHook(db) },
  };
  const auth = betterAuth(options);

  return {
    auth,
    writeAccount: async (userId, fields) => {
      const context = await auth.$context;

      await context.internalAdapter.updateUser(userId, fields);
    },
  };
}

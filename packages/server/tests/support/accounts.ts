import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { createApp } from "../../src/app";
import type { AccountsConfig, AppConfig } from "../../src/app";
import { openOfflineDatabase } from "../../src/dev/offline-database";
import type { AccountRateRule, AccountRateRules } from "../../src/middlewares/account-rate-limit";
import type { MailMessage, Mailer } from "../../src/mail/mailer";
import { MS_PER_MINUTE } from "../../src/utils/time";
import type { TestDatabase } from "../db/databases";
import { userIdOf } from "./groups";
import { SECRET_KEY } from "./required-vars";
import { temporaryFolder } from "./temporary-folders";

const BASE_URL = "https://spendid.example.com";

/**
 * Folder of the media files of the applications of a test run, unless a test gives its own.
 *
 * Each run gets a new folder, created by the first upload and removed when the run ends.
 */
export const TEST_STORAGE_DIR = join(temporaryFolder("storage"), "media");

/** Origin of the web client of the test instance. */
export const WEB_ORIGIN = new URL(BASE_URL).origin;

/** Origin of a site that is not allowed to write. */
export const FOREIGN_ORIGIN = "https://attacker.example.net";

/** Limits of an action that only a test of a limit reaches. */
const TEST_ACCOUNT_RATE_RULE: AccountRateRule = {
  perAccount: { max: 1000, windowMs: MS_PER_MINUTE },
  perIp: { max: 1000, windowMs: MS_PER_MINUTE },
};

/** Limits of every action that only a test of a limit reaches; such a test replaces the one it exercises. */
export const TEST_ACCOUNT_RATE_RULES: AccountRateRules = {
  join: TEST_ACCOUNT_RATE_RULE,
  upload: TEST_ACCOUNT_RATE_RULE,
  "create-group": TEST_ACCOUNT_RATE_RULE,
  "link-participant": TEST_ACCOUNT_RATE_RULE,
  mutate: TEST_ACCOUNT_RATE_RULE,
  "read-pages": TEST_ACCOUNT_RATE_RULE,
  "list-groups": TEST_ACCOUNT_RATE_RULE,
  "read-balances": TEST_ACCOUNT_RATE_RULE,
  "change-password": TEST_ACCOUNT_RATE_RULE,
};

/** A password that the password rules accept. */
export const PASSWORD = "correct horse";

/** Account signed up by the tests unless they name another one. */
export const ALICE = { email: "alice@example.org", password: PASSWORD, name: "Alice" };

/** Credentials and profile sent to sign up. */
export type SignUpBody = {
  readonly email: string;
  readonly password: string;
  readonly name: string;
  readonly locale?: string;
  readonly registrationCode?: string;
  readonly image?: string;
};

/** Mailer that keeps the e-mails it is given, for a test to read the links they carry. */
export type RecordingMailer = Mailer & {
  readonly sent: MailMessage[];
};

/**
 * Creates a mailer that sends nothing and keeps every e-mail.
 *
 * @returns The mailer, whose `sent` grows with each e-mail.
 */
export function recordingMailer(): RecordingMailer {
  const sent: MailMessage[] = [];

  return {
    sent,
    send: async (message) => {
      sent.push(message);
    },
  };
}

/**
 * Builds the application over a database that never connects, with a closed registration.
 *
 * For the tests of what does not depend on the accounts: the routes are declared, none reads a row.
 *
 * @param config - Settings of the application, without accounts.
 * @returns The application.
 */
export function createOfflineApp(config: Omit<AppConfig, "accounts"> = {}): OpenAPIHono {
  return createApp({
    ...config,
    accounts: {
      database: openOfflineDatabase(),
      baseUrl: BASE_URL,
      secret: SECRET_KEY,
      allowedOrigins: [WEB_ORIGIN],
      registration: { mode: "closed" },
      trustProxy: false,
      storageDir: TEST_STORAGE_DIR,
    },
  });
}

/**
 * Builds the application with accounts on a migrated test database, with open registration by default.
 *
 * The requests of the accounts are limited far above what a test sends, unless the overrides set their limits.
 *
 * @param database - Migrated test database.
 * @param overrides - Settings of the accounts that replace the defaults.
 * @param appConfig - Other settings of the application, such as its limits.
 * @returns The application.
 */
export function createAccountsApp(
  database: TestDatabase,
  overrides: Partial<AccountsConfig> = {},
  appConfig: Omit<AppConfig, "accounts"> = {},
): OpenAPIHono {
  return createApp({
    ...appConfig,
    accounts: {
      database,
      baseUrl: BASE_URL,
      secret: SECRET_KEY,
      allowedOrigins: [WEB_ORIGIN],
      registration: { mode: "open" },
      trustProxy: false,
      accountRateRules: TEST_ACCOUNT_RATE_RULES,
      storageDir: TEST_STORAGE_DIR,
      ...overrides,
    },
  });
}

/**
 * Sends a JSON `POST` from the web client of the instance.
 *
 * @param app - Application to call.
 * @param path - Path of the route.
 * @param body - Body, sent as JSON.
 * @param headers - Headers added or replaced, such as `authorization` or another `origin`.
 * @returns The response.
 */
export async function postJson(
  app: OpenAPIHono,
  path: string,
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
): Promise<Response> {
  return await app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", origin: WEB_ORIGIN, ...headers },
    body: JSON.stringify(body),
  });
}

/**
 * Signs up through better-auth.
 *
 * @param app - Application to call.
 * @param body - Credentials and profile; {@link ALICE} by default.
 * @returns The response.
 */
export async function signUp(app: OpenAPIHono, body: SignUpBody = ALICE): Promise<Response> {
  return await postJson(app, "/auth/sign-up/email", body);
}

/**
 * Signs in through better-auth, as the mobile app does, and returns its bearer token.
 *
 * @param app - Application to call.
 * @param email - Address of the account; Alice's by default.
 * @param password - Password of the account.
 * @returns The bearer token of the new session.
 * @throws {Error} The sign-in did not answer 200 with a token.
 */
export async function signInForToken(
  app: OpenAPIHono,
  email: string = ALICE.email,
  password: string = PASSWORD,
): Promise<string> {
  const response = await postJson(app, "/auth/sign-in/email", { email, password });
  const token = response.headers.get("set-auth-token");

  if (response.status !== 200 || token === null) {
    throw new Error(`The sign-in answered ${response.status} without a token: ${await response.text()}`);
  }

  return token;
}

/**
 * Builds the header of a request authenticated by a bearer token.
 *
 * @param token - Token of the session.
 * @returns The `authorization` header.
 */
export function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

/**
 * Reads the part of a bearer token that better-auth names a session by, its `session.token`.
 *
 * @param token - Bearer token, signed.
 * @returns The token without its signature.
 */
export function sessionTokenOf(token: string): string {
  return token.split(".")[0] ?? "";
}

/**
 * Reads the profile of the account of a token.
 *
 * @param app - Application to call.
 * @param token - Token of the session.
 * @returns The response of `GET /v1/users/me`.
 */
export async function getProfileWith(app: OpenAPIHono, token: string): Promise<Response> {
  return await app.request("/v1/users/me", { headers: bearer(token) });
}

/** Account signed up and signed in by a test, with the bearer token of its session. */
export type TestAccount = {
  readonly userId: string;
  /** Display name, which the participant of the account takes in the groups it creates. */
  readonly name: string;
  readonly token: string;
};

/**
 * Signs up an account named after its e-mail address, and signs it in.
 *
 * @param app - Application to call.
 * @param database - Database of the application, to read the identifier of the account from.
 * @param name - Display name; the address is the name in lowercase at example.org.
 * @param locale - Language of the account; en-US by default.
 * @returns The account and its token.
 */
export async function signUpAccount(
  app: OpenAPIHono,
  database: TestDatabase,
  name: string,
  locale?: string,
): Promise<TestAccount> {
  const email = `${name.toLowerCase().replaceAll(/[^a-z0-9]/g, "")}@example.org`;

  await signUp(app, { email, password: PASSWORD, name, ...(locale === undefined ? {} : { locale }) });

  return { userId: await userIdOf(database.db, email), name, token: await signInForToken(app, email) };
}

/**
 * Sends a request from the web client of the instance as an account, with a JSON body when there is one.
 *
 * @param app - Application to call.
 * @param method - HTTP method.
 * @param path - Path of the route, with its prefix.
 * @param token - Token of the session; none for a request without a session.
 * @param body - Body, sent as JSON.
 * @returns The response.
 */
export async function requestAs(
  app: OpenAPIHono,
  method: string,
  path: string,
  token: string | undefined,
  body?: unknown,
): Promise<Response> {
  const headers: Record<string, string> = { origin: WEB_ORIGIN, ...(token === undefined ? {} : bearer(token)) };

  if (body === undefined) {
    return await app.request(path, { method, headers });
  }

  return await app.request(path, {
    method,
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

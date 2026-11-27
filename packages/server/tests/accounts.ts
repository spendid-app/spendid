import type { OpenAPIHono } from "@hono/zod-openapi";
import { createApp } from "../src/app";
import type { AccountsConfig } from "../src/app";
import type { MailMessage, Mailer } from "../src/mail/mailer";
import type { TestDatabase } from "./db/databases";
import { SECRET_KEY } from "./required-vars";

const BASE_URL = "https://spendid.example.com";

/** Origin of the web client of the test instance. */
export const WEB_ORIGIN = new URL(BASE_URL).origin;

/** Origin of a site that is not allowed to write. */
export const FOREIGN_ORIGIN = "https://attacker.example.net";

/** A password that the password rules accept. */
export const PASSWORD = "correct horse";

/** Account signed up by the tests unless they name another one. */
export const ALICE = {
  email: "alice@example.org",
  password: PASSWORD,
  name: "Alice",
};

/** Credentials and profile sent to sign up. */
export type SignUpBody = {
  readonly email: string;
  readonly password: string;
  readonly name: string;
  readonly locale?: string;
  readonly registrationCode?: string;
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
 * Builds the application with accounts on a migrated test database, with open registration by default.
 *
 * @param database - Migrated test database.
 * @param overrides - Settings that replace the defaults.
 * @returns The application.
 */
export function createAccountsApp(database: TestDatabase, overrides: Partial<AccountsConfig> = {}): OpenAPIHono {
  return createApp({
    accounts: {
      database,
      baseUrl: BASE_URL,
      secret: SECRET_KEY,
      allowedOrigins: [WEB_ORIGIN],
      registration: { mode: "open" },
      trustProxy: false,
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
    headers: {
      "content-type": "application/json",
      origin: WEB_ORIGIN,
      ...headers,
    },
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
  const response = await postJson(app, "/auth/sign-in/email", {
    email,
    password,
  });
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
 * Reads the profile of the account of a token.
 *
 * @param app - Application to call.
 * @param token - Token of the session.
 * @returns The response of `GET /v1/users/me`.
 */
export async function getProfileWith(app: OpenAPIHono, token: string): Promise<Response> {
  return await app.request("/v1/users/me", { headers: bearer(token) });
}

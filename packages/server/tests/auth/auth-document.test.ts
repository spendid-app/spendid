import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import * as clientSchemas from "@spendid/client/schemas";
import { AUTH_PREFIX } from "../../src/auth/paths";
import { migrateToLatest } from "../../src/db/migrator";
import {
  FOREIGN_ORIGIN,
  PASSWORD,
  bearer,
  createAccountsApp,
  postJson,
  signInForToken,
  signUp,
} from "../support/accounts";
import { routeKey } from "../support/authorization-rows";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { readExportedOperations } from "../support/exported-document";
import type { ExportedOperation } from "../support/exported-document";

/** The authentication routes that the clients call or will call, which the exported document describes, and no other one. */
const CLIENT_AUTH_ROUTES = [
  "POST /auth/sign-up/email",
  "POST /auth/sign-in/email",
  "POST /auth/sign-out",
  "POST /auth/request-password-reset",
  "POST /auth/reset-password",
  "POST /auth/change-password",
  "POST /auth/send-verification-email",
  "GET /auth/list-sessions",
  "POST /auth/revoke-session",
  "POST /auth/revoke-other-sessions",
];

/** Routes that the OpenAPI plugin of better-auth would add: its schema and its reference page. */
const PLUGIN_PATHS = [`${AUTH_PREFIX}/open-api/generate-schema`, `${AUTH_PREFIX}/reference`];

const AUTH_ERROR_BODY_REF = "#/components/schemas/AuthErrorBody";

const authOperations = readExportedOperations().filter((operation) => operation.path.startsWith(`${AUTH_PREFIX}/`));

function authOperation(operationId: string): ExportedOperation {
  const operation = authOperations.find((candidate) => candidate.operationId === operationId);

  if (operation === undefined) {
    throw new Error(`The exported document has no authentication operation ${operationId}.`);
  }

  return operation;
}

describe("authentication routes in the exported document", () => {
  test("are the routes the clients call, and only those", () => {
    expect(authOperations.map(routeKey).toSorted()).toEqual(CLIENT_AUTH_ROUTES.toSorted());
  });

  test("are served at the root of the instance, outside the versioned API", () => {
    expect(authOperations.map((operation) => operation.basePath)).toEqual(authOperations.map(() => ""));
  });
});

describe.each(DATABASE_KINDS)("authentication routes on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
  });

  afterAll(async () => {
    await database.destroy();
  });

  test.each(PLUGIN_PATHS)("the server does not serve %s", async (path) => {
    expect((await app.request(path)).status).toBe(404);
    expect((await postJson(app, path, {})).status).toBe(404);
  });

  test.each([
    ["signUp", "a password too short", async (): Promise<Response> => await signUp(app, newAccount("short"))],
    [
      "signUp",
      "an address already used",
      async (): Promise<Response> => {
        const account = newAccount(PASSWORD);

        await signUp(app, account);

        return await signUp(app, account);
      },
    ],
    [
      "signIn",
      "a wrong password",
      async (): Promise<Response> => {
        const account = newAccount(PASSWORD);

        await signUp(app, account);

        return await postJson(app, "/auth/sign-in/email", { email: account.email, password: `${PASSWORD} wrong` });
      },
    ],
    [
      "resetPassword",
      "an unknown token",
      async (): Promise<Response> =>
        await postJson(app, "/auth/reset-password", { token: "unknown", newPassword: PASSWORD }),
    ],
    ["listSessions", "a request without a session", async () => await app.request("/auth/list-sessions")],
    [
      "revokeOtherSessions",
      "a request without a session",
      async () => await postJson(app, "/auth/revoke-other-sessions", {}),
    ],
    [
      "revokeSession",
      "a request without a session",
      async () => await postJson(app, "/auth/revoke-session", { token: "x" }),
    ],
    [
      "changePassword",
      "a wrong current password",
      async (): Promise<Response> => {
        const account = newAccount(PASSWORD);

        await signUp(app, account);
        const token = await signInForToken(app, account.email);
        const body = { currentPassword: `${PASSWORD} wrong`, newPassword: `${PASSWORD} renewed` };

        return await postJson(app, "/auth/change-password", body, bearer(token));
      },
    ],
    [
      "requestPasswordReset",
      "a page of a foreign origin",
      async (): Promise<Response> =>
        await postJson(app, "/auth/request-password-reset", { email: "a@example.org", redirectTo: FOREIGN_ORIGIN }),
    ],
    [
      "sendVerificationEmail",
      "a page of a foreign origin",
      async (): Promise<Response> =>
        await postJson(app, "/auth/send-verification-email", { email: "a@example.org", callbackURL: FOREIGN_ORIGIN }),
    ],
    [
      "sendVerificationEmail",
      "a server without e-mails",
      async (): Promise<Response> => await postJson(app, "/auth/send-verification-email", { email: "a@example.org" }),
    ],
  ])(
    "%s answers %s with a status and an AuthErrorBody that the document declares",
    async (operationId, _case, send) => {
      const response = await send();
      const declared = authOperation(operationId).responses[String(response.status)];

      expect(response.ok).toBe(false);
      expect(declared?.content?.["application/json"]).toEqual({ schema: { $ref: AUTH_ERROR_BODY_REF } });
      clientSchemas.zAuthErrorBody.parse(await response.json());
    },
  );
});

type NewAccount = {
  readonly email: string;
  readonly password: string;
  readonly name: string;
};

function newAccount(password: string): NewAccount {
  return { email: `${Bun.randomUUIDv7()}@example.org`, password, name: "Ana" };
}

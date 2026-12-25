import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import {
  AUTH_PREFIX,
  CHANGE_PASSWORD_PATH,
  REVOKE_OTHER_SESSIONS_PATH,
  REVOKE_SESSION_PATH,
  REVOKE_SESSIONS_PATH,
  SIGN_OUT_PATH,
} from "../../src/auth/paths";
import { migrateToLatest } from "../../src/db/migrator";
import { createDocumentOnlyApp } from "../../src/dev/openapi-document";
import { ACCOUNT_HEADER } from "../../src/middlewares/session";
import { listRoutePolicies } from "../../src/routes/route-policy";
import { API_PREFIX } from "../../src/utils/openapi";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import {
  PASSWORD,
  WEB_ORIGIN,
  bearer,
  createAccountsApp,
  getProfileWith,
  postJson,
  sessionTokenOf,
  signInForToken,
  signUpAccount,
} from "../support/accounts";
import type { TestAccount } from "../support/accounts";
import { errorCode } from "../support/error-body";
import { readExportedOperations, servedPath } from "../support/exported-document";
import { asMember, asOwner, insertGroup } from "../support/groups";
import type { GroupFixture } from "../support/groups";

/** Signing up the accounts hashes their passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const BOB_EMAIL = "bob@example.org";

const MISMATCH_STATUS = 412;

/** Value of every path parameter: a refused request never reads it. */
const UNREAD_ID = "0190a5c0-0000-7000-8000-0000000000ff";

/** Routes of better-auth that change the account of the session, and that the clients call. */
const DESCRIBED_AUTH_WRITE_PATHS = [
  SIGN_OUT_PATH,
  CHANGE_PASSWORD_PATH,
  REVOKE_SESSION_PATH,
  REVOKE_OTHER_SESSIONS_PATH,
].map((path) => `${AUTH_PREFIX}${path}`);

/** The same with the route that no client calls, which the document leaves out. */
const AUTH_WRITE_PATHS = [...DESCRIBED_AUTH_WRITE_PATHS, `${AUTH_PREFIX}${REVOKE_SESSIONS_PATH}`];

describe.each(DATABASE_KINDS)("a request meant for another account than that of the session, on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let alice: TestAccount;
  let bob: TestAccount;

  /** Sends a request with the session of Bob, meant for an account when one is given. */
  async function requestAsBob(method: string, path: string, accountId?: string): Promise<Response> {
    return await app.request(path, {
      method,
      headers: {
        origin: WEB_ORIGIN,
        ...bearer(bob.token),
        ...(accountId === undefined ? {} : { [ACCOUNT_HEADER]: accountId }),
      },
    });
  }

  async function groupOwnedByBob(): Promise<GroupFixture> {
    return await insertGroup(database.db, "Shared", [asOwner(bob), asMember(alice)]);
  }

  async function groupStatus(group: GroupFixture): Promise<number> {
    return (await requestAsBob("GET", `${API_PREFIX}/groups/${group.id}`)).status;
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    alice = await signUpAccount(app, database, "Alice");
    bob = await signUpAccount(app, database, "Bob");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("is refused by every route that needs a session, before anything else is checked", async () => {
    const routes = listRoutePolicies(app).filter(({ policy }) => policy.access !== "public");
    const answers = await Promise.all(
      routes.map(async ({ method, path }) => {
        const response = await requestAsBob(method, path.replaceAll(/:\w+/g, UNREAD_ID), alice.userId);

        return [`${method} ${path}`, response.status, await errorCode(response)] as const;
      }),
    );

    expect(routes.length).toBeGreaterThan(0);
    expect(answers).toEqual(
      routes.map(({ method, path }) => [`${method} ${path}`, MISMATCH_STATUS, "account_mismatch"] as const),
    );
  });

  test("deletes no group, while the account of the session does", async () => {
    const group = await groupOwnedByBob();
    const path = `${API_PREFIX}/groups/${group.id}`;

    expect((await requestAsBob("DELETE", path, alice.userId)).status).toBe(MISMATCH_STATUS);
    expect(await groupStatus(group)).toBe(200);

    expect((await requestAsBob("DELETE", path, bob.userId)).status).toBe(204);
    expect(await groupStatus(group)).toBe(410);
  });

  test("is not looked for in a request that names no account", async () => {
    const group = await groupOwnedByBob();

    expect((await requestAsBob("DELETE", `${API_PREFIX}/groups/${group.id}`)).status).toBe(204);
  });

  test("is refused with the session cookie that the tabs of a browser share", async () => {
    const group = await groupOwnedByBob();
    const signedIn = await postJson(app, "/auth/sign-in/email", { email: BOB_EMAIL, password: PASSWORD });
    const cookie = signedIn.headers
      .getSetCookie()
      .map((header) => header.split(";")[0])
      .join("; ");
    const response = await app.request(`${API_PREFIX}/groups/${group.id}`, {
      method: "DELETE",
      headers: { origin: WEB_ORIGIN, cookie, [ACCOUNT_HEADER]: alice.userId },
    });

    expect(response.status).toBe(MISMATCH_STATUS);
    expect(await groupStatus(group)).toBe(200);
  });

  test("changes no password and ends no session", async () => {
    const otherDevice = await signInForToken(app, BOB_EMAIL);
    const body = { currentPassword: PASSWORD, newPassword: "battery staple", token: sessionTokenOf(otherDevice) };
    const headers = { ...bearer(bob.token), [ACCOUNT_HEADER]: alice.userId };
    const answers = await Promise.all(
      AUTH_WRITE_PATHS.map(async (path) => await errorCode(await postJson(app, path, body, headers))),
    );

    expect(answers).toEqual(AUTH_WRITE_PATHS.map(() => "account_mismatch"));
    expect((await getProfileWith(app, otherDevice)).status).toBe(200);
    expect((await getProfileWith(app, bob.token)).status).toBe(200);
    expect(await signInForToken(app, BOB_EMAIL)).toBeString();
  });

  test("signs out the account it names, and succeeds once its session has already ended", async () => {
    const device = await signInForToken(app, BOB_EMAIL);
    const headers = { ...bearer(device), [ACCOUNT_HEADER]: bob.userId };
    const signOutPath = `${AUTH_PREFIX}${SIGN_OUT_PATH}`;

    expect((await postJson(app, signOutPath, {}, headers)).status).toBe(200);
    expect((await getProfileWith(app, device)).status).toBe(401);
    expect((await postJson(app, signOutPath, {}, headers)).status).toBe(200);
  });
});

describe("the refusal of a request meant for another account", () => {
  test("is declared by the exported document on every operation it covers, and on no other", () => {
    const needingSession = listRoutePolicies(createDocumentOnlyApp())
      .filter(({ policy }) => policy.access !== "public")
      .map(({ method, path }) => `${method} ${path.replaceAll(/:(\w+)/g, "{$1}")}`);
    const declared = readExportedOperations()
      .filter((operation) => Object.keys(operation.responses).includes(String(MISMATCH_STATUS)))
      .map((operation) => `${operation.method.toUpperCase()} ${servedPath(operation)}`);

    expect(declared.toSorted()).toEqual(
      [...needingSession, ...DESCRIBED_AUTH_WRITE_PATHS.map((path) => `POST ${path}`)].toSorted(),
    );
  });
});

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { DEFAULT_SERVER_LIMITS, MAX_CATEGORIES_PER_GROUP } from "@spendid/shared";
import type { ServerLimits } from "@spendid/shared";
import rootManifest from "../../../../package.json" with { type: "json" };
import type { AppConfig } from "../../src/app";
import { migrateToLatest } from "../../src/db/migrator";
import { CLIENT_HEADER } from "../../src/middlewares/client-version";
import { serverInfoSchema } from "../../src/models/server-info";
import type { ServerInfo } from "../../src/models/server-info";
import { defineRoute } from "../../src/routes/route-policy";
import { SERVER_INFO_PATH } from "../../src/routes/server-info";
import type { RegistrationPolicy } from "../../src/services/accounts/registration";
import { API_PREFIX } from "../../src/utils/openapi";
import { createAccountsApp, createOfflineApp, recordingMailer } from "../support/accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { errorCode } from "../support/error-body";

const SERVER_INFO_URL = `${API_PREFIX}${SERVER_INFO_PATH}`;

const MIN_CLIENT_VERSION = "1.4.0";

/** Header of a mobile app older than {@link MIN_CLIENT_VERSION}. */
const OLD_CLIENT = { [CLIENT_HEADER]: "android/1.3.9" };

/** A synchronization route, which refuses a client older than the minimum. */
const SNAPSHOT_URL = `${API_PREFIX}/groups/0190a5c0-0000-7000-8000-000000000001/snapshot`;

/** Limits that differ from the defaults, as `LIMIT_*` variables would set them. */
const CHANGED_LIMITS: ServerLimits = {
  participantsPerGroup: 12,
  expensesPerGroup: 345,
  photosPerExpense: 2,
  photoBytes: 3 * 1024 * 1024,
};

/** What the server serves of {@link CHANGED_LIMITS}, with the category limit that every instance shares. */
const SERVED_CHANGED_LIMITS: ServerInfo["limits"] = { ...CHANGED_LIMITS, categoriesPerGroup: MAX_CATEGORIES_PER_GROUP };

const REGISTRATION_POLICIES: readonly RegistrationPolicy[] = [
  { mode: "open" },
  { mode: "invite", inviteCode: "secret-invite-code" },
  { mode: "closed" },
];

/** What the server answers with the default settings and no accounts. */
const DEFAULT_SERVER_INFO: ServerInfo = {
  version: rootManifest.version,
  registration: "closed",
  sendsEmails: false,
  pushProviders: [],
  limits: { ...DEFAULT_SERVER_LIMITS, categoriesPerGroup: MAX_CATEGORIES_PER_GROUP },
  minClientVersion: null,
};

async function readServerInfo(response: Response): Promise<ServerInfo> {
  expect(response.status).toBe(200);

  return serverInfoSchema.strict().parse(await response.json());
}

async function serverInfoOf(config: Omit<AppConfig, "accounts"> = {}): Promise<ServerInfo> {
  return await readServerInfo(await createOfflineApp(config).request(SERVER_INFO_URL));
}

describe("GET /v1/server", () => {
  test("answers the version of the root package.json, no push service and the default limits", async () => {
    expect(await serverInfoOf()).toEqual(DEFAULT_SERVER_INFO);
  });

  test("answers the limits of the instance, and the category limit that every instance shares", async () => {
    expect((await serverInfoOf({ limits: CHANGED_LIMITS })).limits).toEqual(SERVED_CHANGED_LIMITS);
  });

  test("answers the minimum client version when MIN_CLIENT_VERSION is set, null otherwise", async () => {
    expect((await serverInfoOf({ minClientVersion: MIN_CLIENT_VERSION })).minClientVersion).toBe(MIN_CLIENT_VERSION);
    expect((await serverInfoOf()).minClientVersion).toBeNull();
  });

  test("answers a client older than the minimum, which the synchronization routes refuse", async () => {
    const app = createOfflineApp({ minClientVersion: MIN_CLIENT_VERSION });

    app.openapi(
      defineRoute(
        { access: "public", versioned: true },
        {
          method: "get",
          path: `${API_PREFIX}/groups/{groupId}/snapshot`,
          responses: { 204: { description: "Read." } },
        },
      ),
      (c) => c.body(null, 204),
    );

    const info = await app.request(SERVER_INFO_URL, { headers: OLD_CLIENT });
    const snapshot = await app.request(SNAPSHOT_URL, { headers: OLD_CLIENT });

    expect((await readServerInfo(info)).minClientVersion).toBe(MIN_CLIENT_VERSION);
    expect(snapshot.status).toBe(426);
    expect(await errorCode(snapshot)).toBe("client_too_old");
  });

  test("answers a client whose version header is malformed", async () => {
    const response = await createOfflineApp().request(SERVER_INFO_URL, {
      headers: { [CLIENT_HEADER]: "not a version" },
    });

    expect(response.status).toBe(200);
  });
});

describe.each(DATABASE_KINDS)("GET /v1/server with accounts on %s", (kind) => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test.each(REGISTRATION_POLICIES)("answers the registration mode $mode without a session", async (registration) => {
    const app = createAccountsApp(database, { registration });

    expect((await readServerInfo(await app.request(SERVER_INFO_URL))).registration).toBe(registration.mode);
  });

  test("answers that it sends e-mails only with a mailer", async () => {
    const withMailer = createAccountsApp(database, { mailer: recordingMailer() });
    const withoutMailer = createAccountsApp(database);

    expect((await readServerInfo(await withMailer.request(SERVER_INFO_URL))).sendsEmails).toBe(true);
    expect((await readServerInfo(await withoutMailer.request(SERVER_INFO_URL))).sendsEmails).toBe(false);
  });

  test("answers every setting to an old client without a session, and nothing else", async () => {
    const app = createAccountsApp(database, {}, { limits: CHANGED_LIMITS, minClientVersion: MIN_CLIENT_VERSION });

    expect(await readServerInfo(await app.request(SERVER_INFO_URL, { headers: OLD_CLIENT }))).toEqual({
      ...DEFAULT_SERVER_INFO,
      registration: "open",
      limits: SERVED_CHANGED_LIMITS,
      minClientVersion: MIN_CLIENT_VERSION,
    });
  });
});

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono, z } from "@hono/zod-openapi";
import { ERROR_CODES } from "@spendid/shared";
import type { AppConfig } from "../../src/app";
import { AUTH_PREFIX } from "../../src/auth/paths";
import { migrateToLatest } from "../../src/db/migrator";
import { errorBodySchema } from "../../src/models/error";
import { groupSchema } from "../../src/models/groups";
import { invitationPreviewSchema } from "../../src/models/invitations";
import type { HttpErrorCode } from "../../src/utils/errors";
import { API_PREFIX, API_TITLE, API_VERSION, OPENAPI_DOC_PATH, OPENAPI_VERSION } from "../../src/utils/openapi";
import { bearer, createAccountsApp, signUpAccount } from "../support/accounts";
import type { TestAccount } from "../support/accounts";
import { GROUP_ROUTE_ROWS, PROBE_ROWS, PUBLIC_ROUTES, routeKey } from "../support/authorization-rows";
import type { AuthorizationRow, DocumentedRoute, RowRequest } from "../support/authorization-rows";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import {
  deleteGroup,
  insertGroup,
  participantIdOf,
  regenerateJoinToken,
  removeMember,
  asMember,
  asOwner,
} from "../support/groups";
import type { FixtureMember, GroupFixture } from "../support/groups";
import { joinPath, previewPath } from "../support/invitation-api";
import { documentSchema } from "../support/openapi-document";
import { fillPath, requestHeaders, requestInit, sendRouteRequest } from "../support/route-requests";
import {
  MEMBER_PROBE_PATH,
  OWNER_PROBE_PATH,
  createGroupProbeRouter,
  membershipBodySchema,
} from "../support/probe-routes";
import { SETUP_TIMEOUT_MS } from "../support/timeouts";
import { writeWebClientBuild } from "../support/web-client-build";

/** Prefix of the paths of the OpenAPI document that belong to one group. */
const GROUP_PATH_PREFIX = "/groups/{groupId}";

const HTTP_METHODS: ReadonlySet<string> = new Set(["get", "put", "post", "delete", "patch", "head", "options"]);

/** Outcome of each route, by `METHOD path`: the status, followed by the error code when the call failed. */
type RouteOutcomes = Record<string, string>;

/** Outcomes of the preview and of the join of an invitation link. */
type InvitationOutcomes = {
  readonly preview: string;
  readonly join: string;
};

function errorOutcome(code: HttpErrorCode): string {
  return `${ERROR_CODES[code].httpStatus} ${code}`;
}

const UNAUTHENTICATED = errorOutcome("unauthenticated");

const FORBIDDEN = errorOutcome("forbidden");

const NOT_FOUND = errorOutcome("not_found");

const GROUP_DELETED = errorOutcome("group_deleted");

const UNKNOWN_TOKEN = "unknown-token";

/** Identifier that no row holds. */
const UNKNOWN_ID = "0190a5c0-0000-7000-8000-0000000000fe";

/** Body of a join that an allowed account sends: it creates its own participant. */
const JOIN_BODY = { newParticipantName: "Newcomer" };

/** Applications that the routes are checked on: serving the web client changes the routes that a request matches. */
const WEB_CLIENT_SETUPS = ["without the web client", "with the web client served"] as const;

type WebClientSetup = (typeof WEB_CLIENT_SETUPS)[number];

const AUTHORIZATION_SETUPS = DATABASE_KINDS.flatMap((kind) => WEB_CLIENT_SETUPS.map((setup) => [kind, setup] as const));

function appConfigFor(setup: WebClientSetup): Omit<AppConfig, "accounts"> {
  return setup === "with the web client served" ? { webClientDir: writeWebClientBuild() } : {};
}

function isGroupPath(path: string): boolean {
  return path === GROUP_PATH_PREFIX || path.startsWith(`${GROUP_PATH_PREFIX}/`);
}

/** Whether a path is one of the authentication routes, which better-auth serves outside the versioned API. */
function isAuthPath(path: string): boolean {
  return path.startsWith(`${AUTH_PREFIX}/`);
}

/** Lists the routes of an OpenAPI document whose path a filter keeps. */
function documentedRoutes(document: unknown, keep: (path: string) => boolean): DocumentedRoute[] {
  const { paths } = documentSchema.parse(document);

  return Object.entries(paths)
    .filter(([path]) => keep(path))
    .flatMap(([path, item]) =>
      Object.keys(item)
        .filter((method) => HTTP_METHODS.has(method))
        .map((method) => ({ method, path })),
    );
}

/** Lists the routes of a group in an OpenAPI document. */
function documentedGroupRoutes(document: unknown): DocumentedRoute[] {
  return documentedRoutes(document, isGroupPath);
}

/** Gives every parameter of a path a value that names nothing, such as an unknown identifier or token. */
function unknownParams(path: string): Record<string, string> {
  return Object.fromEntries([...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => [name ?? "", UNKNOWN_ID]));
}

/** Keys of the routes of a list that another list lacks. */
function keysMissingFrom(routes: readonly DocumentedRoute[], from: readonly DocumentedRoute[]): string[] {
  const present = new Set(from.map(routeKey));

  return routes.map(routeKey).filter((key) => !present.has(key));
}

/** Reads the status of a response, followed by the code of its error body when it failed. */
async function outcome(response: Response): Promise<string> {
  if (response.ok) {
    return String(response.status);
  }

  return `${response.status} ${errorBodySchema.parse(await response.json()).code}`;
}

/** Lists the probe routes in the OpenAPI document of their own router. */
function probeRoutes(): DocumentedRoute[] {
  return documentedGroupRoutes(
    createGroupProbeRouter().getOpenAPI31Document({
      openapi: OPENAPI_VERSION,
      info: { title: API_TITLE, version: API_VERSION },
    }),
  );
}

function sameOutcomeForAll(rows: readonly AuthorizationRow[], expected: string): RouteOutcomes {
  return Object.fromEntries(rows.map((row) => [routeKey(row), expected]));
}

function sameOutcomeForPreviewAndJoin(expected: string): InvitationOutcomes {
  return { preview: expected, join: expected };
}

type AccountName = "owner" | "member" | "outsider" | "otherGroupMember" | "removedMember" | "formerMember";

describe.each(AUTHORIZATION_SETUPS)("authorization of the group routes on %s %s", (kind, setup) => {
  const rows: readonly AuthorizationRow[] = [...GROUP_ROUTE_ROWS, ...PROBE_ROWS];
  let database: TestDatabase;
  let app: OpenAPIHono;
  let accounts: Record<AccountName, TestAccount>;
  /** Group of `owner` and `member`, which `removedMember` left and whose link `outsider` held before it was revoked. */
  let sharedGroup: GroupFixture;
  let otherGroup: GroupFixture;
  /** Group deleted while `formerMember` was a member of it, after `removedMember` was removed from it. */
  let deletedGroup: GroupFixture;
  let revokedToken: string;
  let currentToken: string;

  async function signUpAccounts(): Promise<Record<AccountName, TestAccount>> {
    return {
      owner: await signUpAccount(app, database, "owner"),
      member: await signUpAccount(app, database, "member"),
      outsider: await signUpAccount(app, database, "outsider"),
      otherGroupMember: await signUpAccount(app, database, "otherGroupMember"),
      removedMember: await signUpAccount(app, database, "removedMember"),
      formerMember: await signUpAccount(app, database, "formerMember"),
    };
  }

  async function insertSharedGroup(): Promise<void> {
    sharedGroup = await insertGroup(database.db, "Shared", [
      asOwner(accounts.owner),
      asMember(accounts.member),
      asMember(accounts.removedMember),
    ]);
    await removeMember(database.db, sharedGroup.id, accounts.removedMember.userId);
    revokedToken = sharedGroup.joinToken;
    currentToken = await regenerateJoinToken(database.db, sharedGroup.id);
  }

  async function insertDeletedGroup(): Promise<void> {
    deletedGroup = await insertGroup(database.db, "Deleted", [
      asMember(accounts.formerMember),
      asMember(accounts.removedMember),
    ]);
    await removeMember(database.db, deletedGroup.id, accounts.removedMember.userId);
    await deleteGroup(database.db, deletedGroup.id);
  }

  function unknownGroup(): GroupFixture {
    return { ...sharedGroup, id: Bun.randomUUIDv7() };
  }

  /** Request of a row on a group: the one its `prepare` builds on a group made for it, its `request` otherwise. */
  async function rowRequest(row: AuthorizationRow, group: GroupFixture, prepared: boolean): Promise<RowRequest> {
    const target = { group, memberId: accounts.member.userId };

    if (prepared && row.prepare !== undefined) {
      return await row.prepare({ ...target, db: database.db });
    }

    return row.request?.(target) ?? {};
  }

  async function callRoute(
    row: AuthorizationRow,
    group: GroupFixture,
    account: TestAccount | undefined,
    prepared = false,
  ): Promise<Response> {
    const request = await rowRequest(row, group, prepared);

    return await sendRouteRequest(
      app,
      row,
      { ...request, params: { ...request.params, groupId: group.id } },
      account?.token,
    );
  }

  /** Calls every row on one group as one account, and reads the outcome of each route. */
  async function outcomes(group: GroupFixture, account: TestAccount | undefined): Promise<RouteOutcomes> {
    const results = await Promise.all(
      rows.map(async (row) => [routeKey(row), await outcome(await callRoute(row, group, account))] as const),
    );

    return Object.fromEntries(results);
  }

  /** Members of the group made for a row: the caller alone in its role, or `owner` and `member`. */
  function rowMembers(row: AuthorizationRow, caller: FixtureMember): FixtureMember[] {
    return row.callerAlone === true ? [caller] : [asOwner(accounts.owner), asMember(accounts.member)];
  }

  /** Calls every row as an allowed account, each on a new group of its own, since a route may delete it. */
  async function outcomesOnNewGroups(caller: FixtureMember, account: TestAccount): Promise<RouteOutcomes> {
    const results = await Promise.all(
      rows.map(async (row) => {
        const group = await insertGroup(database.db, routeKey(row), rowMembers(row, caller));

        return [routeKey(row), await outcome(await callRoute(row, group, account, true))] as const;
      }),
    );

    return Object.fromEntries(results);
  }

  async function previewAndJoin(token: string, account: TestAccount | undefined): Promise<[Response, Response]> {
    return [
      await app.request(previewPath(token), { headers: requestHeaders(account?.token) }),
      await app.request(joinPath(token), requestInit("POST", account?.token, JOIN_BODY)),
    ];
  }

  async function invitationOutcomes(token: string, account: TestAccount | undefined): Promise<InvitationOutcomes> {
    const [preview, join] = await previewAndJoin(token, account);

    return { preview: await outcome(preview), join: await outcome(join) };
  }

  /** Reads the membership that the middleware gives a route of the shared group. */
  async function membershipOf(account: TestAccount): Promise<z.infer<typeof membershipBodySchema>> {
    const path = fillPath(MEMBER_PROBE_PATH, { groupId: sharedGroup.id });
    const response = await app.request(`${API_PREFIX}${path}`, { headers: bearer(account.token) });

    expect(response.status).toBe(200);

    return membershipBodySchema.parse(await response.json());
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} }, appConfigFor(setup));
    app.route(API_PREFIX, createGroupProbeRouter());
    accounts = await signUpAccounts();
    await insertSharedGroup();
    otherGroup = await insertGroup(database.db, "Other", [asOwner(accounts.otherGroupMember)]);
    await insertDeletedGroup();
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  describe("matrix", () => {
    test("every route under /groups/{groupId} of the OpenAPI document of /v1/doc has a row", async () => {
      const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
      const documented = documentedGroupRoutes(await response.json());

      expect(keysMissingFrom(documented, GROUP_ROUTE_ROWS)).toEqual([]);
      expect(keysMissingFrom(GROUP_ROUTE_ROWS, documented)).toEqual([]);
    });

    describe("on the probe routes", () => {
      test("every probe route has a row", () => {
        expect(keysMissingFrom(probeRoutes(), PROBE_ROWS)).toEqual([]);
      });

      test("a route of a group without a row is reported", () => {
        expect(keysMissingFrom(probeRoutes(), [])).toEqual(PROBE_ROWS.map(routeKey));
      });
    });

    test("without a session, every route answers 401 unauthenticated, before the membership is read", async () => {
      expect(await outcomes(sharedGroup, undefined)).toEqual(sameOutcomeForAll(rows, UNAUTHENTICATED));
      expect(await outcomes(unknownGroup(), undefined)).toEqual(sameOutcomeForAll(rows, UNAUTHENTICATED));
    });

    test("a non-member gets 404 not_found on every route", async () => {
      expect(await outcomes(sharedGroup, accounts.outsider)).toEqual(sameOutcomeForAll(rows, NOT_FOUND));
    });

    test("an unknown group answers 404 not_found on every route, as for a non-member", async () => {
      expect(await outcomes(unknownGroup(), accounts.owner)).toEqual(sameOutcomeForAll(rows, NOT_FOUND));
    });

    test("a participant of another group gets 404 not_found on the group it does not belong to", async () => {
      expect(await outcomes(sharedGroup, accounts.otherGroupMember)).toEqual(sameOutcomeForAll(rows, NOT_FOUND));
      expect(await outcomes(otherGroup, accounts.owner)).toEqual(sameOutcomeForAll(rows, NOT_FOUND));
    });

    test("a removed member gets 404 not_found on every route", async () => {
      expect(await outcomes(sharedGroup, accounts.removedMember)).toEqual(sameOutcomeForAll(rows, NOT_FOUND));
    });

    test("a former member of a deleted group gets 410 group_deleted on every route", async () => {
      expect(await outcomes(deletedGroup, accounts.formerMember)).toEqual(sameOutcomeForAll(rows, GROUP_DELETED));
    });

    test("a deleted group answers 404 not_found to a non-member and to a member removed before the deletion", async () => {
      expect(await outcomes(deletedGroup, accounts.outsider)).toEqual(sameOutcomeForAll(rows, NOT_FOUND));
      expect(await outcomes(deletedGroup, accounts.removedMember)).toEqual(sameOutcomeForAll(rows, NOT_FOUND));
    });

    test("a member gets 403 forbidden on every owner-only route and succeeds on the others", async () => {
      const expected = Object.fromEntries(
        rows.map((row) => [routeKey(row), row.ownerOnly ? FORBIDDEN : String(row.successStatus)]),
      );

      expect(await outcomesOnNewGroups(asMember(accounts.member), accounts.member)).toEqual(expected);
    });

    test("the owner succeeds on every route", async () => {
      const expected = Object.fromEntries(rows.map((row) => [routeKey(row), String(row.successStatus)]));

      expect(await outcomesOnNewGroups(asOwner(accounts.owner), accounts.owner)).toEqual(expected);
    });
  });

  describe("membership middleware", () => {
    test("gives the route the account, the group, the role and the participant linked to the account", async () => {
      const group = { id: sharedGroup.id, title: sharedGroup.title, currency: sharedGroup.currency };

      expect(await membershipOf(accounts.owner)).toEqual({
        userId: accounts.owner.userId,
        group,
        role: "owner",
        participantId: participantIdOf(sharedGroup, accounts.owner.userId),
      });
      expect(await membershipOf(accounts.member)).toEqual({
        userId: accounts.member.userId,
        group,
        role: "member",
        participantId: participantIdOf(sharedGroup, accounts.member.userId),
      });
    });

    test("the owner check answers 403 forbidden to a member before the request is validated", async () => {
      const path = fillPath(OWNER_PROBE_PATH, { groupId: sharedGroup.id });
      const response = await app.request(`${API_PREFIX}${path}`, {
        method: "POST",
        headers: requestHeaders(accounts.member.token),
      });

      expect(await outcome(response)).toBe(FORBIDDEN);
    });
  });

  describe("invitation links", () => {
    test("the current token of a group leads the preview and the join to the group", async () => {
      const joinable = await insertGroup(database.db, "Joinable", [asOwner(accounts.owner)]);
      const [preview, join] = await previewAndJoin(joinable.joinToken, accounts.outsider);

      expect([preview.status, join.status]).toEqual([200, 200]);
      expect(invitationPreviewSchema.parse(await preview.json()).title).toBe("Joinable");
      expect(groupSchema.parse(await join.json())).toMatchObject({ id: joinable.id, role: "member" });
    });

    test("an unknown token answers 404 not_found on the preview and on the join", async () => {
      expect(await invitationOutcomes(UNKNOWN_TOKEN, accounts.outsider)).toEqual(
        sameOutcomeForPreviewAndJoin(NOT_FOUND),
      );
    });

    test("the holder of a revoked link gets 404 not_found on the preview, the join and the group routes", async () => {
      expect(await invitationOutcomes(revokedToken, accounts.outsider)).toEqual(
        sameOutcomeForPreviewAndJoin(NOT_FOUND),
      );
      expect(await outcomes(sharedGroup, accounts.outsider)).toEqual(sameOutcomeForAll(rows, NOT_FOUND));
    });

    test("the link of a deleted group answers 404 not_found on the preview and on the join", async () => {
      expect(await invitationOutcomes(deletedGroup.joinToken, accounts.formerMember)).toEqual(
        sameOutcomeForPreviewAndJoin(NOT_FOUND),
      );
    });

    test("without a session, the preview and the join answer 401 unauthenticated", async () => {
      expect(await invitationOutcomes(currentToken, undefined)).toEqual(sameOutcomeForPreviewAndJoin(UNAUTHENTICATED));
      expect(await invitationOutcomes(UNKNOWN_TOKEN, undefined)).toEqual(sameOutcomeForPreviewAndJoin(UNAUTHENTICATED));
    });
  });
});

describe.each(AUTHORIZATION_SETUPS)("authorization of the routes outside the groups on %s %s", (kind, setup) => {
  let database: TestDatabase;
  let app: OpenAPIHono;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {}, appConfigFor(setup));
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("without a session, only the public routes answer; every other one answers 401 unauthenticated", async () => {
    const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
    const documented = documentedRoutes(await response.json(), (path) => !isGroupPath(path) && !isAuthPath(path));
    const publicKeys = new Set(PUBLIC_ROUTES.map(routeKey));
    const outcomes = await Promise.all(
      documented.map(async (route) => {
        const sent = await sendRouteRequest(app, route, { params: unknownParams(route.path) }, undefined);

        return [routeKey(route), await outcome(sent)];
      }),
    );

    expect(keysMissingFrom(PUBLIC_ROUTES, documented)).toEqual([]);
    expect(Object.fromEntries(outcomes)).toEqual(
      Object.fromEntries(
        documented.map((route) => [routeKey(route), publicKeys.has(routeKey(route)) ? "200" : UNAUTHENTICATED]),
      ),
    );
  });

  test.each(["/users/unknown", "/groups/unknown-id/unknown", "/invitations/unknown-token/unknown", "/events/unknown"])(
    "without a session, the unknown path %s answers 401 unauthenticated",
    async (path) => {
      const response = await app.request(`${API_PREFIX}${path}`);

      expect(response.status).toBe(401);
      expect(await outcome(response)).toBe(UNAUTHENTICATED);
    },
  );

  test("without a session, an unknown path outside the account routes answers 404", async () => {
    expect((await app.request(`${API_PREFIX}/unknown`)).status).toBe(404);
  });
});

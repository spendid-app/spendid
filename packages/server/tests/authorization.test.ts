import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { ERROR_CODES } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { errorBodySchema } from "../src/models/error";
import { groupSchema } from "../src/models/groups";
import { invitationPreviewSchema } from "../src/models/invitations";
import type { HttpErrorCode } from "../src/utils/errors";
import { API_PREFIX, API_TITLE, API_VERSION, OPENAPI_DOC_PATH, OPENAPI_VERSION } from "../src/utils/openapi";
import { PASSWORD, WEB_ORIGIN, bearer, createAccountsApp, signInForToken, signUp } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { deleteGroup, insertGroup, participantIdOf, regenerateJoinToken, removeMember, userIdOf } from "./groups";
import type { FixtureMember, GroupFixture } from "./groups";
import {
  GROUP_PROBE_PATH,
  MEMBER_PROBE_PATH,
  OWNER_PROBE_BODY,
  OWNER_PROBE_PATH,
  createGroupProbeRouter,
  membershipBodySchema,
} from "./probe-routes";

/** Signing up and signing in the accounts of the matrix hashes six passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** Prefix of the paths of the OpenAPI document that belong to one group. */
const GROUP_PATH_PREFIX = "/groups/{groupId}";

const HTTP_METHODS: ReadonlySet<string> = new Set(["get", "put", "post", "delete", "patch", "head", "options"]);

/** A route of an OpenAPI document: its lowercase method and its path as the document writes it. */
type DocumentedRoute = {
  readonly method: string;
  readonly path: string;
};

/** Path parameters other than `groupId` and body of the request that an allowed account sends to a route. */
type RowRequest = {
  readonly params?: Readonly<Record<string, string>>;
  readonly body?: unknown;
};

/** What the request of a row is built from: the group it is sent on, and the `member` account of the matrix. */
type RowTarget = {
  readonly group: GroupFixture;
  readonly memberId: string;
};

/** Row of the authorization matrix: who may call a route of a group, and how. */
type AuthorizationRow = DocumentedRoute & {
  /** Whether only the owner may call the route; a member then gets 403 `forbidden`. */
  readonly ownerOnly: boolean;
  /** Status the route answers to an allowed account, on a group of its own made for the row. */
  readonly successStatus: number;
  /**
   * Whether the group made for the row has the caller as its only member, in its own role.
   *
   * For a route that the owner may call only as the last member, such as leaving; `owner` and `member` otherwise.
   */
  readonly callerAlone?: boolean;
  readonly request?: (target: RowTarget) => RowRequest;
};

/** Outcome of each route, by `METHOD path`: the status, followed by the error code when the call failed. */
type RouteOutcomes = Record<string, string>;

/** Outcomes of the preview and of the join of an invitation link. */
type InvitationOutcomes = {
  readonly preview: string;
  readonly join: string;
};

/**
 * Rows of the routes of the application under `/groups/{groupId}`.
 *
 * Every route of a group adds its row here: the test fails while a route of the OpenAPI document of `/v1/doc` has
 * none, and while a row names a route that the document does not list.
 */
const GROUP_ROUTE_ROWS: readonly AuthorizationRow[] = [
  {
    method: "get",
    path: "/groups/{groupId}",
    ownerOnly: false,
    successStatus: 200,
  },
  {
    method: "delete",
    path: "/groups/{groupId}",
    ownerOnly: true,
    successStatus: 204,
  },
  {
    method: "post",
    path: "/groups/{groupId}/invitation/regenerate",
    ownerOnly: true,
    successStatus: 200,
  },
  {
    method: "put",
    path: "/groups/{groupId}/archive",
    ownerOnly: false,
    successStatus: 204,
  },
  {
    method: "delete",
    path: "/groups/{groupId}/archive",
    ownerOnly: false,
    successStatus: 204,
  },
  {
    method: "post",
    path: "/groups/{groupId}/leave",
    ownerOnly: false,
    successStatus: 204,
    callerAlone: true,
  },
  {
    method: "post",
    path: "/groups/{groupId}/transfer-ownership",
    ownerOnly: true,
    successStatus: 204,
    request: ({ memberId }) => ({ body: { userId: memberId } }),
  },
  {
    method: "delete",
    path: "/groups/{groupId}/members/{userId}",
    ownerOnly: true,
    successStatus: 204,
    request: ({ memberId }) => ({ params: { userId: memberId } }),
  },
];

/** Rows of the probe routes, which run the middlewares until the application has routes of its own. */
const PROBE_ROWS: readonly AuthorizationRow[] = [
  {
    method: "put",
    path: GROUP_PROBE_PATH,
    ownerOnly: false,
    successStatus: 200,
  },
  {
    method: "get",
    path: MEMBER_PROBE_PATH,
    ownerOnly: false,
    successStatus: 200,
  },
  {
    method: "post",
    path: OWNER_PROBE_PATH,
    ownerOnly: true,
    successStatus: 200,
    request: () => ({ body: OWNER_PROBE_BODY }),
  },
];

const documentSchema = z.object({
  paths: z.record(z.string(), z.record(z.string(), z.unknown())),
});

function errorOutcome(code: HttpErrorCode): string {
  return `${ERROR_CODES[code].httpStatus} ${code}`;
}

const UNAUTHENTICATED = errorOutcome("unauthenticated");

const FORBIDDEN = errorOutcome("forbidden");

const NOT_FOUND = errorOutcome("not_found");

const GROUP_DELETED = errorOutcome("group_deleted");

const UNKNOWN_TOKEN = "unknown-token";

/** Body of a join that an allowed account sends: it creates its own participant. */
const JOIN_BODY = { newParticipantName: "Newcomer" };

function routeKey(route: DocumentedRoute): string {
  return `${route.method.toUpperCase()} ${route.path}`;
}

function isGroupPath(path: string): boolean {
  return path === GROUP_PATH_PREFIX || path.startsWith(`${GROUP_PATH_PREFIX}/`);
}

/** Lists the routes of a group in an OpenAPI document. */
function documentedGroupRoutes(document: unknown): DocumentedRoute[] {
  const { paths } = documentSchema.parse(document);

  return Object.entries(paths)
    .filter(([path]) => isGroupPath(path))
    .flatMap(([path, item]) =>
      Object.keys(item)
        .filter((method) => HTTP_METHODS.has(method))
        .map((method) => ({
          method,
          path,
        })),
    );
}

/** Keys of the routes of a list that another list lacks. */
function keysMissingFrom(routes: readonly DocumentedRoute[], from: readonly DocumentedRoute[]): string[] {
  const present = new Set(from.map(routeKey));

  return routes.map(routeKey).filter((key) => !present.has(key));
}

function fillPath(path: string, params: Readonly<Record<string, string>>): string {
  return path.replaceAll(/\{(\w+)\}/g, (_placeholder, name: string) => {
    const value = params[name];

    if (value === undefined) {
      throw new Error(`The path ${path} needs a value for the parameter ${name}.`);
    }

    return encodeURIComponent(value);
  });
}

function previewPath(token: string): string {
  return `${API_PREFIX}/invitations/${encodeURIComponent(token)}`;
}

function joinPath(token: string): string {
  return `${previewPath(token)}/join`;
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
      info: {
        title: API_TITLE,
        version: API_VERSION,
      },
    }),
  );
}

function sameOutcomeForAll(rows: readonly AuthorizationRow[], expected: string): RouteOutcomes {
  return Object.fromEntries(rows.map((row) => [routeKey(row), expected]));
}

function sameOutcomeForPreviewAndJoin(expected: string): InvitationOutcomes {
  return {
    preview: expected,
    join: expected,
  };
}

type AccountName = "owner" | "member" | "outsider" | "otherGroupMember" | "removedMember" | "formerMember";

type TestAccount = {
  readonly userId: string;
  readonly token: string;
};

/** Headers of a write from the web client, signed in as the account when there is one. */
function requestHeaders(account: TestAccount | undefined): Record<string, string> {
  return {
    origin: WEB_ORIGIN,
    ...(account === undefined ? {} : bearer(account.token)),
  };
}

/** Builds a request as the account, with a JSON body when there is one. */
function requestInit(method: string, account: TestAccount | undefined, body: unknown): RequestInit {
  if (body === undefined) {
    return {
      method,
      headers: requestHeaders(account),
    };
  }

  return {
    method,
    headers: {
      ...requestHeaders(account),
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  };
}

function asOwner(account: TestAccount): FixtureMember {
  return {
    userId: account.userId,
    role: "owner",
  };
}

function asMember(account: TestAccount): FixtureMember {
  return {
    userId: account.userId,
    role: "member",
  };
}

describe.each(DATABASE_KINDS)("authorization of the group routes on %s", (kind) => {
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

  async function signUpAccount(name: AccountName): Promise<TestAccount> {
    const email = `${name.toLowerCase()}@example.org`;

    await signUp(app, {
      email,
      password: PASSWORD,
      name,
    });

    return {
      userId: await userIdOf(database.db, email),
      token: await signInForToken(app, email),
    };
  }

  async function signUpAccounts(): Promise<Record<AccountName, TestAccount>> {
    return {
      owner: await signUpAccount("owner"),
      member: await signUpAccount("member"),
      outsider: await signUpAccount("outsider"),
      otherGroupMember: await signUpAccount("otherGroupMember"),
      removedMember: await signUpAccount("removedMember"),
      formerMember: await signUpAccount("formerMember"),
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
    return {
      ...sharedGroup,
      id: Bun.randomUUIDv7(),
    };
  }

  async function callRoute(
    row: AuthorizationRow,
    group: GroupFixture,
    account: TestAccount | undefined,
  ): Promise<Response> {
    const { params = {}, body } =
      row.request?.({
        group,
        memberId: accounts.member.userId,
      }) ?? {};
    const path = fillPath(row.path, {
      ...params,
      groupId: group.id,
    });

    return await app.request(`${API_PREFIX}${path}`, requestInit(row.method.toUpperCase(), account, body));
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

        return [routeKey(row), await outcome(await callRoute(row, group, account))] as const;
      }),
    );

    return Object.fromEntries(results);
  }

  async function previewAndJoin(token: string, account: TestAccount | undefined): Promise<[Response, Response]> {
    return [
      await app.request(previewPath(token), { headers: requestHeaders(account) }),
      await app.request(joinPath(token), requestInit("POST", account, JOIN_BODY)),
    ];
  }

  async function invitationOutcomes(token: string, account: TestAccount | undefined): Promise<InvitationOutcomes> {
    const [preview, join] = await previewAndJoin(token, account);

    return {
      preview: await outcome(preview),
      join: await outcome(join),
    };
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
    app = createAccountsApp(database, { rateLimits: {} });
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
      const group = {
        id: sharedGroup.id,
        title: sharedGroup.title,
        currency: sharedGroup.currency,
      };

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
        headers: requestHeaders(accounts.member),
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
      expect(groupSchema.parse(await join.json())).toMatchObject({
        id: joinable.id,
        role: "member",
      });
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

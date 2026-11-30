import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createRoute, z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { MEMBER_ROLES } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import type { InvitationEnv } from "../src/middlewares/invitation";
import { requireOwner } from "../src/middlewares/membership";
import type { GroupEnv } from "../src/middlewares/membership";
import { errorBodySchema } from "../src/models/error";
import { API_PREFIX, API_TITLE, API_VERSION, OPENAPI_DOC_PATH, OPENAPI_VERSION } from "../src/utils/openapi";
import { createRouter } from "../src/utils/router";
import { PASSWORD, WEB_ORIGIN, bearer, createAccountsApp, signInForToken, signUp } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { deleteGroup, insertGroup, participantIdOf, regenerateJoinToken, removeMember, userIdOf } from "./groups";
import type { GroupFixture } from "./groups";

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

/** Row of the authorization matrix: who may call a route of a group, and how. */
type AuthorizationRow = DocumentedRoute & {
  /** Whether only the owner may call the route; a member then gets 403 `forbidden`. */
  readonly ownerOnly: boolean;
  /** Status the route answers to an allowed account, on a group of its own made for the row. */
  readonly successStatus: number;
  readonly request?: (group: GroupFixture) => RowRequest;
};

/**
 * Rows of the routes of the application under `/groups/{groupId}`.
 *
 * Every route of a group adds its row here: the test fails while a route of the OpenAPI document of `/v1/doc` has
 * none, and while a row names a route that the document does not list.
 */
const GROUP_ROUTE_ROWS: readonly AuthorizationRow[] = [];

const documentSchema = z.object({
  paths: z.record(z.string(), z.record(z.string(), z.unknown())),
});

const membershipBodySchema = z.object({
  userId: z.string(),
  group: z.object({
    id: z.string(),
    title: z.string(),
    currency: z.string(),
  }),
  role: z.enum(MEMBER_ROLES),
  participantId: z.string(),
});

const invitationBodySchema = z.object({ groupId: z.string() });

const ownerProbeBodySchema = z.object({ confirmed: z.literal(true) });

const membershipContent = { "application/json": { schema: membershipBodySchema } };

const invitationContent = { "application/json": { schema: invitationBodySchema } };

const groupParams = z.object({ groupId: z.string() });

const tokenParams = z.object({ token: z.string() });

/**
 * Creates routes of a group that exist only in this test, behind the middlewares of the application.
 *
 * They answer the membership the middleware gave them. `PUT /groups/{groupId}` checks the path of the group itself,
 * which the contract does not use with this method.
 */
function createGroupProbeRouter(): OpenAPIHono<GroupEnv> {
  const membershipResponses = {
    200: {
      description: "The membership of the caller.",
      content: membershipContent,
    },
  };

  return createRouter<GroupEnv>()
    .openapi(
      createRoute({
        method: "put",
        path: "/groups/{groupId}",
        request: { params: groupParams },
        responses: membershipResponses,
      }),
      function handleGroupProbe(c) {
        return c.json(c.var.membership, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/groups/{groupId}/probe",
        request: { params: groupParams },
        responses: membershipResponses,
      }),
      function handleMemberProbe(c) {
        return c.json(c.var.membership, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/groups/{groupId}/probe/owner",
        middleware: [requireOwner],
        request: {
          params: groupParams,
          body: {
            required: true,
            content: { "application/json": { schema: ownerProbeBodySchema } },
          },
        },
        responses: membershipResponses,
      }),
      function handleOwnerProbe(c) {
        return c.json(c.var.membership, 200);
      },
    );
}

/**
 * Creates the invitation routes of the contract, which exist only in this test until the group routes serve them.
 *
 * They answer the invitation the middleware resolved. A route of the application on the same path answers first.
 */
function createInvitationProbeRouter(): OpenAPIHono<InvitationEnv> {
  const invitationResponses = {
    200: {
      description: "The invitation resolved from the token.",
      content: invitationContent,
    },
  };

  return createRouter<InvitationEnv>()
    .openapi(
      createRoute({
        method: "get",
        path: "/invitations/{token}",
        request: { params: tokenParams },
        responses: invitationResponses,
      }),
      function handlePreviewProbe(c) {
        return c.json(c.var.invitation, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/invitations/{token}/join",
        request: { params: tokenParams },
        responses: invitationResponses,
      }),
      function handleJoinProbe(c) {
        return c.json(c.var.invitation, 200);
      },
    );
}

const PROBE_ROWS: readonly AuthorizationRow[] = [
  {
    method: "put",
    path: "/groups/{groupId}",
    ownerOnly: false,
    successStatus: 200,
  },
  {
    method: "get",
    path: "/groups/{groupId}/probe",
    ownerOnly: false,
    successStatus: 200,
  },
  {
    method: "post",
    path: "/groups/{groupId}/probe/owner",
    ownerOnly: true,
    successStatus: 200,
    request: () => ({ body: { confirmed: true } }),
  },
];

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

/** Keys of the routes that one list has and the other has not. */
function keysMissingFrom(routes: readonly DocumentedRoute[], from: readonly DocumentedRoute[]): string[] {
  const present = new Set(from.map(routeKey));

  return routes.map(routeKey).filter((key) => !present.has(key));
}

function fillPath(path: string, params: Readonly<Record<string, string>>): string {
  return path.replaceAll(/\{(\w+)\}/g, (_placeholder, name: string) => {
    const value = params[name];

    if (value === undefined) {
      throw new Error(`The row of ${path} gives no value for the parameter ${name}.`);
    }

    return encodeURIComponent(value);
  });
}

/** Reads the status of a response, followed by the code of its error body when it failed. */
async function outcome(response: Response): Promise<string> {
  if (response.ok) {
    return String(response.status);
  }

  return `${response.status} ${errorBodySchema.parse(await response.json()).code}`;
}

function expectedForAll(rows: readonly AuthorizationRow[], expected: string): Record<string, string> {
  return Object.fromEntries(rows.map((row) => [routeKey(row), expected]));
}

type AccountName = "owner" | "member" | "outsider" | "stranger" | "removed" | "former";

type TestAccount = {
  readonly userId: string;
  readonly token: string;
};

describe.each(DATABASE_KINDS)("authorization of the group routes on %s", (kind) => {
  const rows: readonly AuthorizationRow[] = [...GROUP_ROUTE_ROWS, ...PROBE_ROWS];
  const groupProbeRouter = createGroupProbeRouter();
  let database: TestDatabase;
  let app: OpenAPIHono;
  let accounts: Record<AccountName, TestAccount>;
  /** Group of `owner` and `member`, from which `removed` was removed and whose link `outsider` held. */
  let shared: GroupFixture;
  /** Group of `stranger` only. */
  let other: GroupFixture;
  /** Group deleted while `former` was a member of it, after `removed` was removed from it. */
  let deleted: GroupFixture;
  let revokedToken: string;
  let currentToken: string;

  async function signUpAccount(name: AccountName): Promise<TestAccount> {
    const email = `${name}@example.org`;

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

  async function callRoute(
    row: AuthorizationRow,
    group: GroupFixture,
    account: TestAccount | undefined,
  ): Promise<Response> {
    const { params = {}, body } = row.request?.(group) ?? {};
    const headers: Record<string, string> = {
      origin: WEB_ORIGIN,
      ...(account === undefined ? {} : bearer(account.token)),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    };

    return await app.request(
      `${API_PREFIX}${fillPath(row.path, {
        ...params,
        groupId: group.id,
      })}`,
      {
        method: row.method.toUpperCase(),
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
  }

  /** Calls every row on one group as one account, and reads the outcome of each route. */
  async function outcomes(
    selected: readonly AuthorizationRow[],
    group: GroupFixture,
    account: TestAccount | undefined,
  ): Promise<Record<string, string>> {
    const results = await Promise.all(
      selected.map(async (row) => [routeKey(row), await outcome(await callRoute(row, group, account))] as const),
    );

    return Object.fromEntries(results);
  }

  /** Calls every row as an allowed account, each on a new group of `owner` and `member`, since a route may delete it. */
  async function outcomesOnNewGroups(
    selected: readonly AuthorizationRow[],
    name: AccountName,
  ): Promise<Record<string, string>> {
    const results = await Promise.all(
      selected.map(async (row) => {
        const group = await insertGroup(database.db, routeKey(row), [
          {
            userId: accounts.owner.userId,
            role: "owner",
          },
          {
            userId: accounts.member.userId,
            role: "member",
          },
        ]);

        return [routeKey(row), await outcome(await callRoute(row, group, accounts[name]))] as const;
      }),
    );

    return Object.fromEntries(results);
  }

  async function callInvitation(
    method: "GET" | "POST",
    path: string,
    account: TestAccount | undefined,
  ): Promise<Response> {
    return await app.request(`${API_PREFIX}${path}`, {
      method,
      headers: {
        origin: WEB_ORIGIN,
        ...(account === undefined ? {} : bearer(account.token)),
      },
    });
  }

  /** Previews and joins with a token, and reads the outcome of both. */
  async function invitationOutcomes(token: string, account: TestAccount | undefined): Promise<string[]> {
    const preview = await callInvitation("GET", `/invitations/${encodeURIComponent(token)}`, account);
    const join = await callInvitation("POST", `/invitations/${encodeURIComponent(token)}/join`, account);

    return [await outcome(preview), await outcome(join)];
  }

  /** Reads the membership that the middleware gives a route of the shared group. */
  async function membershipOf(account: TestAccount): Promise<z.infer<typeof membershipBodySchema>> {
    const response = await app.request(`${API_PREFIX}/groups/${shared.id}/probe`, { headers: bearer(account.token) });

    expect(response.status).toBe(200);

    return membershipBodySchema.parse(await response.json());
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    app.route(API_PREFIX, groupProbeRouter);
    app.route(API_PREFIX, createInvitationProbeRouter());

    accounts = {
      owner: await signUpAccount("owner"),
      member: await signUpAccount("member"),
      outsider: await signUpAccount("outsider"),
      stranger: await signUpAccount("stranger"),
      removed: await signUpAccount("removed"),
      former: await signUpAccount("former"),
    };
    shared = await insertGroup(database.db, "Shared", [
      {
        userId: accounts.owner.userId,
        role: "owner",
      },
      {
        userId: accounts.member.userId,
        role: "member",
      },
      {
        userId: accounts.removed.userId,
        role: "member",
      },
    ]);
    await removeMember(database.db, shared.id, accounts.removed.userId);
    revokedToken = shared.joinToken;
    currentToken = await regenerateJoinToken(database.db, shared.id);
    other = await insertGroup(database.db, "Other", [
      {
        userId: accounts.stranger.userId,
        role: "owner",
      },
    ]);
    deleted = await insertGroup(database.db, "Deleted", [
      {
        userId: accounts.former.userId,
        role: "member",
      },
      {
        userId: accounts.removed.userId,
        role: "member",
      },
    ]);
    await removeMember(database.db, deleted.id, accounts.removed.userId);
    await deleteGroup(database.db, deleted.id);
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

    test("a route of a group without a row is reported", () => {
      const documented = documentedGroupRoutes(
        groupProbeRouter.getOpenAPI31Document({
          openapi: OPENAPI_VERSION,
          info: {
            title: API_TITLE,
            version: API_VERSION,
          },
        }),
      );

      expect(keysMissingFrom(documented, PROBE_ROWS)).toEqual([]);
      expect(keysMissingFrom(documented, [])).toEqual(PROBE_ROWS.map(routeKey));
    });

    test("without a session, every route answers 401 unauthenticated, before the membership is read", async () => {
      const unknown = {
        ...shared,
        id: Bun.randomUUIDv7(),
      };

      expect(await outcomes(rows, shared, undefined)).toEqual(expectedForAll(rows, "401 unauthenticated"));
      expect(await outcomes(rows, unknown, undefined)).toEqual(expectedForAll(rows, "401 unauthenticated"));
    });

    test("a non-member gets 404 not_found on every route", async () => {
      expect(await outcomes(rows, shared, accounts.outsider)).toEqual(expectedForAll(rows, "404 not_found"));
    });

    test("an unknown group answers 404 not_found on every route, as for a non-member", async () => {
      const unknown = {
        ...shared,
        id: Bun.randomUUIDv7(),
      };

      expect(await outcomes(rows, unknown, accounts.owner)).toEqual(expectedForAll(rows, "404 not_found"));
    });

    test("a participant of another group gets 404 not_found on the group it does not belong to", async () => {
      expect(await outcomes(rows, shared, accounts.stranger)).toEqual(expectedForAll(rows, "404 not_found"));
      expect(await outcomes(rows, other, accounts.owner)).toEqual(expectedForAll(rows, "404 not_found"));
    });

    test("a removed member gets 404 not_found on every route", async () => {
      expect(await outcomes(rows, shared, accounts.removed)).toEqual(expectedForAll(rows, "404 not_found"));
    });

    test("a former member of a deleted group gets 410 group_deleted on every route", async () => {
      expect(await outcomes(rows, deleted, accounts.former)).toEqual(expectedForAll(rows, "410 group_deleted"));
    });

    test("a deleted group answers 404 not_found to a non-member and to a member removed before the deletion", async () => {
      expect(await outcomes(rows, deleted, accounts.outsider)).toEqual(expectedForAll(rows, "404 not_found"));
      expect(await outcomes(rows, deleted, accounts.removed)).toEqual(expectedForAll(rows, "404 not_found"));
    });

    test("a member gets 403 forbidden on every owner-only route and succeeds on the others", async () => {
      const expected = Object.fromEntries(
        rows.map((row) => [routeKey(row), row.ownerOnly ? "403 forbidden" : String(row.successStatus)]),
      );

      expect(await outcomesOnNewGroups(rows, "member")).toEqual(expected);
    });

    test("the owner succeeds on every route", async () => {
      const expected = Object.fromEntries(rows.map((row) => [routeKey(row), String(row.successStatus)]));

      expect(await outcomesOnNewGroups(rows, "owner")).toEqual(expected);
    });
  });

  describe("membership middleware", () => {
    test("gives the route the account, the group, the role and the participant linked to the account", async () => {
      const group = {
        id: shared.id,
        title: shared.title,
        currency: shared.currency,
      };

      expect(await membershipOf(accounts.owner)).toEqual({
        userId: accounts.owner.userId,
        group,
        role: "owner",
        participantId: participantIdOf(shared, accounts.owner.userId),
      });
      expect(await membershipOf(accounts.member)).toEqual({
        userId: accounts.member.userId,
        group,
        role: "member",
        participantId: participantIdOf(shared, accounts.member.userId),
      });
    });

    test("the owner check answers 403 forbidden to a member before the request is validated", async () => {
      const response = await app.request(`${API_PREFIX}/groups/${shared.id}/probe/owner`, {
        method: "POST",
        headers: {
          origin: WEB_ORIGIN,
          ...bearer(accounts.member.token),
        },
      });

      expect(await outcome(response)).toBe("403 forbidden");
    });
  });

  describe("invitation links", () => {
    test("the current token of a group leads the preview and the join to the group", async () => {
      const preview = await callInvitation("GET", `/invitations/${currentToken}`, accounts.outsider);
      const join = await callInvitation("POST", `/invitations/${currentToken}/join`, accounts.outsider);

      expect([preview.status, join.status]).toEqual([200, 200]);
      expect(invitationBodySchema.parse(await preview.json())).toEqual({ groupId: shared.id });
      expect(invitationBodySchema.parse(await join.json())).toEqual({ groupId: shared.id });
    });

    test("an unknown token answers 404 not_found on the preview and on the join", async () => {
      expect(await invitationOutcomes("unknown-token", accounts.outsider)).toEqual(["404 not_found", "404 not_found"]);
    });

    test("the holder of a revoked link gets 404 not_found on the preview, the join and the group routes", async () => {
      expect(await invitationOutcomes(revokedToken, accounts.outsider)).toEqual(["404 not_found", "404 not_found"]);
      expect(await outcomes(rows, shared, accounts.outsider)).toEqual(expectedForAll(rows, "404 not_found"));
    });

    test("the link of a deleted group answers 404 not_found on the preview and on the join", async () => {
      expect(await invitationOutcomes(deleted.joinToken, accounts.former)).toEqual(["404 not_found", "404 not_found"]);
    });

    test("without a session, the preview and the join answer 401 unauthenticated", async () => {
      expect(await invitationOutcomes(currentToken, undefined)).toEqual(["401 unauthenticated", "401 unauthenticated"]);
      expect(await invitationOutcomes("unknown-token", undefined)).toEqual([
        "401 unauthenticated",
        "401 unauthenticated",
      ]);
    });
  });
});

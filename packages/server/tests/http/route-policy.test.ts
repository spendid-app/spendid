import { describe, expect, test } from "bun:test";
import { createRoute, z } from "@hono/zod-openapi";
import { createDocumentOnlyApp } from "../../src/dev/openapi-document";
import { defineRoute, listRoutePolicies, readRoutePolicies } from "../../src/routes/route-policy";
import type { MatchedRoutePolicy, RoutePolicy, RoutePolicyReader } from "../../src/routes/route-policy";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../../src/utils/openapi";
import { createRouter } from "../../src/utils/router";
import { documentSchema } from "../support/openapi-document";

const operationSchema = z.object({ responses: z.record(z.string(), z.unknown()) });

const ITEM_POLICY: RoutePolicy = { access: "member", rate: "join" };

const itemRoute = defineRoute(ITEM_POLICY, {
  method: "get",
  path: "/items/{itemId}",
  responses: { 204: { description: "Read." } },
});

const MATCHED_ITEM_POLICY: MatchedRoutePolicy = { ...ITEM_POLICY, pattern: `${API_PREFIX}/items/:itemId` };

type PolicyProbe = (method: string, path: string) => Promise<MatchedRoutePolicy | undefined>;

/** Reads, for each request sent to a small application, the policy of the route it matched. */
function createProbedApp(withCatchAll = false): PolicyProbe {
  const app = createRouter();
  let policyOf: RoutePolicyReader | undefined;
  let lastPolicy: MatchedRoutePolicy | undefined;

  app.use("*", async function readPolicy(c, next): Promise<void> {
    lastPolicy = policyOf?.(c);
    await next();
  });
  app.route(
    API_PREFIX,
    createRouter().openapi(itemRoute, (c) => c.body(null, 204)),
  );

  if (withCatchAll) {
    app.get("*", (c) => c.body(null, 204));
  }

  policyOf = readRoutePolicies(app);

  return async function probe(method: string, path: string): Promise<MatchedRoutePolicy | undefined> {
    lastPolicy = undefined;
    await app.request(path, { method });

    return lastPolicy;
  };
}

describe("readRoutePolicies", () => {
  const probe = createProbedApp();

  test("gives the policy of the route that a request matched", async () => {
    expect(await probe("GET", `${API_PREFIX}/items/1`)).toEqual(MATCHED_ITEM_POLICY);
  });

  test("gives a HEAD request the policy of the GET route of its path", async () => {
    expect(await probe("HEAD", `${API_PREFIX}/items/1`)).toEqual(MATCHED_ITEM_POLICY);
  });

  test("gives no policy to a preflight OPTIONS request", async () => {
    expect(await probe("OPTIONS", `${API_PREFIX}/items/1`)).toBeUndefined();
  });

  test("gives no policy to an unknown path or a method that the path does not declare", async () => {
    expect(await probe("GET", `${API_PREFIX}/items`)).toBeUndefined();
    expect(await probe("GET", `${API_PREFIX}/items/1/more`)).toBeUndefined();
    expect(await probe("POST", `${API_PREFIX}/items/1`)).toBeUndefined();
  });

  test("gives the policy of the declared route when a catch-all route registered after it matches too", async () => {
    const probeWithCatchAll = createProbedApp(true);

    expect(await probeWithCatchAll("GET", `${API_PREFIX}/items/1`)).toEqual(MATCHED_ITEM_POLICY);
    expect(await probeWithCatchAll("HEAD", `${API_PREFIX}/items/1`)).toEqual(MATCHED_ITEM_POLICY);
    expect(await probeWithCatchAll("GET", `${API_PREFIX}/items`)).toBeUndefined();
  });

  test("throws for a route declared without its policy", () => {
    const app = createRouter().openapi(
      createRoute({ method: "get", path: "/bare", responses: { 204: { description: "Read." } } }),
      (c) => c.body(null, 204),
    );

    expect(() => readRoutePolicies(app)).toThrow("The route GET /bare has no policy: declare it with defineRoute.");
  });
});

describe("the policies of the routes of the application", () => {
  const app = createDocumentOnlyApp();

  test("give a 429 response in the OpenAPI document to every route that sets a rate limit", async () => {
    const document = documentSchema.parse(await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json());
    const limited = listRoutePolicies(app).filter(({ policy }) => policy.rate !== undefined);
    const declared = limited.map(({ method, path }) => {
      const documentedPath = path.slice(API_PREFIX.length).replaceAll(/:(\w+)/g, "{$1}");
      const operation = operationSchema.parse(document.paths[documentedPath]?.[method.toLowerCase()]);

      return [`${method} ${documentedPath}`, Object.keys(operation.responses).includes("429")] as const;
    });

    expect(limited.length).toBeGreaterThan(0);
    expect(declared.filter(([, has429]) => !has429)).toEqual([]);
  });
});

describe("the routes with a rate limit", () => {
  test("are those that cost the server more than a read by key, each counted under its action", () => {
    const limited = listRoutePolicies(createDocumentOnlyApp()).flatMap(({ method, path, policy }) =>
      policy.rate === undefined ? [] : [[`${method} ${path}`, policy.rate] as const],
    );

    expect(Object.fromEntries(limited)).toEqual({
      "GET /v1/groups": "list-groups",
      "POST /v1/groups": "create-group",
      "GET /v1/groups/:groupId/balances": "read-balances",
      "GET /v1/groups/:groupId/snapshot": "read-pages",
      "GET /v1/groups/:groupId/changes": "read-pages",
      "GET /v1/groups/:groupId/activity": "read-pages",
      "GET /v1/users/me/activity": "read-pages",
      "POST /v1/groups/:groupId/mutations": "mutate",
      "PUT /v1/groups/:groupId/members/me/participant": "link-participant",
      "DELETE /v1/groups/:groupId/members/me/participant": "link-participant",
      "POST /v1/groups/:groupId/expenses/:expenseId/attachments": "upload",
      "PUT /v1/users/me/avatar": "upload",
      "POST /v1/invitations/:token/join": "join",
    });
  });
});

describe("the routes that check the client version", () => {
  test("are the synchronization routes, the activities and the groups", () => {
    const versioned = listRoutePolicies(createDocumentOnlyApp())
      .filter(({ policy }) => policy.versioned === true)
      .map(({ method, path }) => `${method} ${path}`)
      .toSorted();

    expect(versioned).toEqual(
      [
        "GET /v1/groups",
        "POST /v1/groups",
        "GET /v1/groups/:groupId/snapshot",
        "GET /v1/groups/:groupId/changes",
        "GET /v1/groups/:groupId/activity",
        "POST /v1/groups/:groupId/mutations",
        "GET /v1/users/me/activity",
      ].toSorted(),
    );
  });
});

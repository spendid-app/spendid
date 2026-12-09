import { describe, expect, test } from "bun:test";
import { createRoute } from "@hono/zod-openapi";
import { createApp } from "../src/app";
import { createBareApp } from "./accounts";
import { documentOnlyAccounts } from "../src/dev/openapi-document";
import { defineRoute, listRoutePolicies, readRoutePolicies } from "../src/routes/route-policy";
import type { RoutePolicy, RoutePolicyReader } from "../src/routes/route-policy";
import { API_PREFIX } from "../src/utils/openapi";
import { createRouter } from "../src/utils/router";

const ITEM_POLICY: RoutePolicy = {
  access: "member",
  rate: "export",
};

const itemRoute = defineRoute(ITEM_POLICY, {
  method: "get",
  path: "/items/{itemId}",
  responses: { 204: { description: "Read." } },
});

/** Reads, for each request sent to a small application, the policy of the route it matched. */
function createProbedApp(): (method: string, path: string) => Promise<RoutePolicy | undefined> {
  const app = createRouter();
  let policyOf: RoutePolicyReader | undefined;
  let lastPolicy: RoutePolicy | undefined;

  app.use("*", async function readPolicy(c, next): Promise<void> {
    lastPolicy = policyOf?.(c);
    await next();
  });
  app.route(
    API_PREFIX,
    createRouter().openapi(itemRoute, (c) => c.body(null, 204)),
  );
  policyOf = readRoutePolicies(app);

  return async function probe(method: string, path: string): Promise<RoutePolicy | undefined> {
    lastPolicy = undefined;
    await app.request(path, { method });

    return lastPolicy;
  };
}

describe("readRoutePolicies", () => {
  const probe = createProbedApp();

  test("gives the policy of the route that a request matched", async () => {
    expect(await probe("GET", `${API_PREFIX}/items/1`)).toEqual(ITEM_POLICY);
  });

  test("gives a HEAD request the policy of the GET route of its path", async () => {
    expect(await probe("HEAD", `${API_PREFIX}/items/1`)).toEqual(ITEM_POLICY);
  });

  test("gives no policy to a preflight OPTIONS request", async () => {
    expect(await probe("OPTIONS", `${API_PREFIX}/items/1`)).toBeUndefined();
  });

  test("gives no policy to an unknown path or a method that the path does not declare", async () => {
    expect(await probe("GET", `${API_PREFIX}/items`)).toBeUndefined();
    expect(await probe("GET", `${API_PREFIX}/items/1/more`)).toBeUndefined();
    expect(await probe("POST", `${API_PREFIX}/items/1`)).toBeUndefined();
  });

  test("throws for a route declared without its policy", () => {
    const app = createRouter().openapi(
      createRoute({
        method: "get",
        path: "/bare",
        responses: { 204: { description: "Read." } },
      }),
      (c) => c.body(null, 204),
    );

    expect(() => readRoutePolicies(app)).toThrow("The route GET /bare has no policy: declare it with defineRoute.");
  });
});

describe("the policies of the routes of the application", () => {
  const app = createApp({ accounts: documentOnlyAccounts() });
  const routes = listRoutePolicies(app);

  test("cover every route, with and without accounts", () => {
    expect(routes.length).toBeGreaterThan(0);
    expect(listRoutePolicies(createBareApp()).length).toBeGreaterThan(0);
  });
});

describe("the routes that check the client version", () => {
  test("are the synchronization routes, the activities and the groups", () => {
    const versioned = listRoutePolicies(createApp({ accounts: documentOnlyAccounts() }))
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

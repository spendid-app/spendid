import { describe, expect, test } from "bun:test";
import { createRoute } from "@hono/zod-openapi";
import { METHOD_NAME_ALL } from "hono/router";
import { TrieRouter } from "hono/router/trie-router";
import { createApp } from "../src/app";
import { documentOnlyAccounts } from "../src/dev/openapi-document";
import { VERSIONED_CLIENT_PATHS } from "../src/middlewares/client-version";
import { defineRoute, listRoutePolicies, readRoutePolicies } from "../src/routes/route-policy";
import type { DeclaredRoutePolicy, RoutePolicy, RoutePolicyReader } from "../src/routes/route-policy";
import { API_PREFIX } from "../src/utils/openapi";
import { createRouter } from "../src/utils/router";

/** Value given to every parameter of a path, to turn a route into a request that it matches. */
const SAMPLE_PARAMETER = "sample";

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

/** Says whether a request matches a path that a middleware was installed on, as the router of Hono matches it. */
function matchesPath(installedMethod: string, installedPath: string, method: string, path: string): boolean {
  const router = new TrieRouter<true>();

  router.add(installedMethod, installedPath, true);

  return router.match(method, path)[0].length > 0;
}

function matchesAnyPath(installedMethod: string, apiPaths: readonly string[], method: string, path: string): boolean {
  return apiPaths.some((apiPath) => matchesPath(installedMethod, `${API_PREFIX}${apiPath}`, method, path));
}

function sampleRequestPath(routePath: string): string {
  return routePath.replaceAll(/:[^/]+/g, SAMPLE_PARAMETER);
}

function isVersionedByTables(route: DeclaredRoutePolicy): boolean {
  return matchesAnyPath(METHOD_NAME_ALL, VERSIONED_CLIENT_PATHS, route.method, sampleRequestPath(route.path));
}

/** What a route requires besides its access (checked by the authorization matrix), as policy and tables give it. */
type RouteRequirements = {
  readonly versioned: boolean;
};

function requirementsOfPolicy(policy: RoutePolicy): RouteRequirements {
  return {
    versioned: policy.versioned ?? false,
  };
}

function requirementsOfTables(route: DeclaredRoutePolicy): RouteRequirements {
  return {
    versioned: isVersionedByTables(route),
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
    expect(listRoutePolicies(createApp()).length).toBeGreaterThan(0);
  });

  test.each(routes.map((route) => [`${route.method} ${route.path}`, route] as const))(
    "%s declares the version check that the path tables give it",
    (_name, route) => {
      expect(requirementsOfPolicy(route.policy)).toEqual(requirementsOfTables(route));
    },
  );
});

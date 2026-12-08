import { describe, expect, test } from "bun:test";
import { createRoute } from "@hono/zod-openapi";
import { DEFAULT_SERVER_LIMITS } from "@spendid/shared";
import { METHOD_NAME_ALL } from "hono/router";
import { TrieRouter } from "hono/router/trie-router";
import { ACCOUNT_PATHS, createApp } from "../src/app";
import { bodyLimitRules, routeBodyLimitBytes } from "../src/body-limits";
import { documentOnlyAccounts } from "../src/dev/openapi-document";
import { VERSIONED_CLIENT_PATHS } from "../src/middlewares/client-version";
import { INVITATION_PATH, JOIN_PATH } from "../src/middlewares/invitation";
import { GROUP_IMPORT_PATH, GROUP_PATH, requireOwner } from "../src/middlewares/membership";
import { ATTACHMENT_UPLOAD_PATH } from "../src/routes/attachments";
import { AVATAR_PATH } from "../src/routes/avatar";
import { GROUP_EXPORT_PATHS } from "../src/routes/group-export";
import { defineRoute, listRoutePolicies, readRoutePolicies } from "../src/routes/route-policy";
import type {
  DeclaredRoutePolicy,
  RouteAccess,
  RoutePolicy,
  RoutePolicyReader,
  RouteRateAction,
} from "../src/routes/route-policy";
import { ACCOUNT_EXPORT_PATH } from "../src/routes/users";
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

/** Rate limits that `createApp` installs in front of the account routes: method, paths and counted action. */
type RateLimitedPaths = {
  readonly method: string;
  readonly paths: readonly string[];
  readonly action: RouteRateAction;
};

const RATE_LIMITED_PATHS: readonly RateLimitedPaths[] = [
  {
    method: "POST",
    paths: [JOIN_PATH],
    action: "join",
  },
  {
    method: "POST",
    paths: [GROUP_IMPORT_PATH],
    action: "import",
  },
  {
    method: "GET",
    paths: [ACCOUNT_EXPORT_PATH, ...GROUP_EXPORT_PATHS],
    action: "export",
  },
  {
    method: "POST",
    paths: [ATTACHMENT_UPLOAD_PATH],
    action: "upload",
  },
  {
    method: "PUT",
    paths: [AVATAR_PATH],
    action: "upload",
  },
];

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

function declaresRequireOwner(app: ReturnType<typeof createApp>, route: DeclaredRoutePolicy): boolean {
  return app.routes.some(
    ({ method, path, handler }) => handler === requireOwner && method === route.method && path === route.path,
  );
}

/** Access that the path tables of `createApp` give a route: session, then membership or invitation. */
function accessOfTables(app: ReturnType<typeof createApp>, route: DeclaredRoutePolicy): RouteAccess {
  const { method } = route;
  const path = sampleRequestPath(route.path);

  if (!matchesAnyPath(METHOD_NAME_ALL, ACCOUNT_PATHS, method, path)) {
    return "public";
  }

  if (matchesAnyPath(METHOD_NAME_ALL, [INVITATION_PATH], method, path)) {
    return "invitation";
  }

  const isImport = method === "POST" && path === `${API_PREFIX}${GROUP_IMPORT_PATH}`;

  if (!isImport && matchesAnyPath(METHOD_NAME_ALL, [GROUP_PATH], method, path)) {
    return declaresRequireOwner(app, route) ? "owner" : "member";
  }

  return "account";
}

function rateOfTables(route: DeclaredRoutePolicy): RouteRateAction | undefined {
  const path = sampleRequestPath(route.path);

  return RATE_LIMITED_PATHS.find(({ method, paths }) => matchesAnyPath(method, paths, route.method, path))?.action;
}

function bodyLimitOfTables(route: DeclaredRoutePolicy): number | undefined {
  const path = sampleRequestPath(route.path);

  return bodyLimitRules(DEFAULT_SERVER_LIMITS).find((rule) => matchesPath(rule.method, rule.path, route.method, path))
    ?.maxBytes;
}

function isVersionedByTables(route: DeclaredRoutePolicy): boolean {
  return matchesAnyPath(METHOD_NAME_ALL, VERSIONED_CLIENT_PATHS, route.method, sampleRequestPath(route.path));
}

/** What a route requires, in the terms that both its policy and the path tables give. */
type RouteRequirements = {
  readonly access: RouteAccess;
  readonly bodyLimitBytes: number | undefined;
  readonly rate: RouteRateAction | undefined;
  readonly versioned: boolean;
};

function requirementsOfPolicy(policy: RoutePolicy): RouteRequirements {
  return {
    access: policy.access,
    bodyLimitBytes:
      policy.bodyLimit === undefined ? undefined : routeBodyLimitBytes(policy.bodyLimit, DEFAULT_SERVER_LIMITS),
    rate: policy.rate,
    versioned: policy.versioned ?? false,
  };
}

function requirementsOfTables(app: ReturnType<typeof createApp>, route: DeclaredRoutePolicy): RouteRequirements {
  return {
    access: accessOfTables(app, route),
    bodyLimitBytes: bodyLimitOfTables(route),
    rate: rateOfTables(route),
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
    "%s declares what the path tables give it",
    (_name, route) => {
      expect(requirementsOfPolicy(route.policy)).toEqual(requirementsOfTables(app, route));
    },
  );

  test("leave no rate limit or body limit of the tables without its route", () => {
    for (const { method, paths, action } of RATE_LIMITED_PATHS) {
      for (const path of paths) {
        const route = routes.find((declared) => declared.method === method && declared.path === `${API_PREFIX}${path}`);

        expect(route?.policy.rate).toBe(action);
      }
    }

    for (const rule of bodyLimitRules(DEFAULT_SERVER_LIMITS).filter(({ path }) => path.startsWith(API_PREFIX))) {
      expect(routes.some((route) => route.method === rule.method && route.path === rule.path)).toBe(true);
    }
  });
});

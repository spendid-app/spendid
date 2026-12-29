import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono, RouteConfig } from "@hono/zod-openapi";
import type { Context } from "hono";
import { matchedRoutes } from "hono/route";
import {
  accountMismatchResponse,
  clientTooOldResponse,
  foreignOriginResponse,
  groupDeletedResponse,
  groupNotFoundResponse,
  ownerOnlyResponse,
  payloadTooLargeResponse,
  rateLimitedResponse,
  unauthenticatedResponse,
  unknownLinkResponse,
  uploadRefusedResponse,
} from "./responses";

/**
 * Who may call a route.
 *
 * - `public`: anyone, without a session.
 * - `account`: a signed-in account.
 * - `invitation`: a signed-in account, on the current invitation link of a group.
 * - `member`: a signed-in member of the group of the path.
 * - `owner`: a signed-in owner of the group of the path.
 */
export type RouteAccess = "public" | "account" | "invitation" | "member" | "owner";

/** Body limit of a route above or below the default one, whose size depends on the limits of the instance. */
export type RouteBodyLimit = "mutation-batch" | "attachment-upload" | "avatar-upload";

/**
 * Requests counted together by the rate limit of the signed-in accounts.
 *
 * - `join`: joins through an invitation link.
 * - `upload`: uploads of images.
 * - `create-group`: creations of a group.
 * - `link-participant`: changes of the participant that the account is linked to.
 * - `mutate`: batches of mutations.
 * - `read-pages`: reads that a client repeats page after page, the snapshot, the changes and the activities.
 * - `list-groups`: reads of the list of groups, each with its totals.
 * - `read-balances`: reads of the balances of a group, which sum every payer and share.
 */
export type RouteRateAction =
  | "join"
  | "upload"
  | "create-group"
  | "link-participant"
  | "mutate"
  | "read-pages"
  | "list-groups"
  | "read-balances";

/** What a route requires of a request, declared with the route. */
export type RoutePolicy = {
  readonly access: RouteAccess;
  /** Body limit of the route; the default one when absent. */
  readonly bodyLimit?: RouteBodyLimit;
  /** Rate limit of the route; none when absent. */
  readonly rate?: RouteRateAction;
  /** Whether the route checks the version of the app that calls it (`x-spendid-client`). */
  readonly versioned?: boolean;
};

/** A route registered on an application, with its policy. */
export type DeclaredRoutePolicy = {
  /** Method of the route, in capitals. */
  readonly method: string;
  /** Path of the route from the root of the application, in the syntax of Hono (`:groupId`). */
  readonly path: string;
  readonly policy: RoutePolicy;
};

/** Policy of the route that a request matched, with the pattern of that route, such as `/v1/groups/:groupId`. */
export type MatchedRoutePolicy = RoutePolicy & {
  readonly pattern: string;
};

/** Gives the policy of the route that a request matched, `undefined` when it matched none. */
export type RoutePolicyReader = (c: Context) => MatchedRoutePolicy | undefined;

/**
 * Key of the policy on the configuration of a route.
 *
 * A symbol survives the copies that mounting a router makes of the configuration, and never reaches the JSON of the
 * OpenAPI document.
 */
const ROUTE_POLICY = Symbol("routePolicy");

type PolicyCarrier = {
  readonly [ROUTE_POLICY]?: RoutePolicy;
};

/** Method under which Hono matches a `HEAD` request: that of the `GET` route of its path. */
const HEAD_MATCHED_AS = "GET";

/** Responses of a route, by status. */
type RouteResponses = RouteConfig["responses"];

/** Methods that only read: a request with another method is a write, which the origin check may refuse. */
const READ_METHODS: ReadonlySet<string> = new Set(["get", "head"]);

/**
 * Gives the error responses that the policy of a route implies.
 *
 * A route with its own body limit declares its 413 itself, since the size depends on the route.
 */
function policyResponses(policy: RoutePolicy, config: RouteConfig): RouteResponses {
  const responses: RouteResponses = {};
  const inGroup = policy.access === "member" || policy.access === "owner";

  if (policy.access !== "public") {
    responses[401] = unauthenticatedResponse;
    responses[412] = accountMismatchResponse;
  }

  if (policy.access === "owner") {
    responses[403] = ownerOnlyResponse;
  } else if (!READ_METHODS.has(config.method)) {
    responses[403] = foreignOriginResponse;
  }

  if (inGroup) {
    responses[404] = groupNotFoundResponse;
    responses[410] = groupDeletedResponse;
  } else if (policy.access === "invitation") {
    responses[404] = unknownLinkResponse;
  }

  if (policy.bodyLimit === undefined && config.request?.body !== undefined) {
    responses[413] = payloadTooLargeResponse;
  }

  if (policy.versioned === true) {
    responses[426] = clientTooOldResponse;
  }

  if (policy.rate !== undefined) {
    responses[429] = policy.rate === "upload" ? uploadRefusedResponse : rateLimitedResponse;
  }

  return responses;
}

/**
 * Declares an API route with its policy.
 *
 * The 401, 403, 404, 410, 412, 413, 426 and 429 responses that the policy implies are added to the route: it declares in
 * `responses` only its success, its own errors and those that differ from the derived ones, which replace them.
 *
 * @param policy - What the route requires of a request.
 * @param config - Configuration of the route, as `createRoute` takes it.
 * @returns The route of `createRoute`, which carries its policy.
 */
export function defineRoute<P extends string, R extends Omit<RouteConfig, "path"> & { path: P }>(
  policy: RoutePolicy,
  config: R,
): ReturnType<typeof createRoute<P, R>> {
  const responses = { ...policyResponses(policy, config), ...config.responses };

  return Object.assign(createRoute({ ...config, responses }), { [ROUTE_POLICY]: policy });
}

function honoPath(openApiPath: string): string {
  return openApiPath.replaceAll(/\{([^}]+)\}/g, ":$1");
}

function policyKey(method: string, path: string): string {
  return `${method.toUpperCase()} ${path}`;
}

/**
 * Lists the routes of an application with their policies.
 *
 * @param app - Application whose routers are all mounted.
 * @returns Every route of its OpenAPI registry, with its path from the root of the application.
 * @throws {Error} If a route was declared without {@link defineRoute}.
 */
export function listRoutePolicies(app: OpenAPIHono): readonly DeclaredRoutePolicy[] {
  return app.openAPIRegistry.definitions.flatMap(function declaredPolicy(definition): DeclaredRoutePolicy[] {
    if (definition.type !== "route") {
      return [];
    }

    const { method, path } = definition.route;
    const policy = (definition.route as RouteConfig & PolicyCarrier)[ROUTE_POLICY];

    if (policy === undefined) {
      throw new Error(`The route ${method.toUpperCase()} ${path} has no policy: declare it with defineRoute.`);
    }

    return [{ method: method.toUpperCase(), path: honoPath(path), policy }];
  });
}

/**
 * Reads the policies of the routes of an application, to find that of each request.
 *
 * A `HEAD` request gets the policy of the `GET` route it matched. A preflight `OPTIONS` request, a request on an
 * unknown path and a request with a method its path does not declare match no route and get `undefined`.
 *
 * Every route that the request matched is looked up, middlewares and catch-all routes included, so that a route
 * registered after the declared ones, such as that of the web client, never hides the policy of the route that answers.
 * When several declared routes match, the first registered answers, and its policy is given.
 *
 * @param app - Application whose routers are all mounted.
 * @returns The reader.
 * @throws {Error} If a route was declared without {@link defineRoute}.
 */
export function readRoutePolicies(app: OpenAPIHono): RoutePolicyReader {
  const policies = new Map(
    listRoutePolicies(app).map(
      ({ method, path, policy }) => [policyKey(method, path), { ...policy, pattern: path }] as const,
    ),
  );

  return function policyOf(c: Context): MatchedRoutePolicy | undefined {
    const method = c.req.method === "HEAD" ? HEAD_MATCHED_AS : c.req.method;

    for (const route of matchedRoutes(c)) {
      const policy = policies.get(policyKey(method, route.path));

      if (policy !== undefined) {
        return policy;
      }
    }

    return undefined;
  };
}

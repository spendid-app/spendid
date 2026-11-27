import type { OpenAPIHono } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { AUTH_PREFIX, createAuth } from "./auth/auth";
import type { AuthSettings, ServerAuth } from "./auth/auth";
import type { OpenDatabase } from "./db/database";
import type { Database } from "./db/schema";
import { DEFAULT_AUTH_RATE_RULES, limitAuthRequests } from "./middlewares/auth-rate-limit";
import type { AuthRateRules } from "./middlewares/auth-rate-limit";
import { VERSIONED_CLIENT_PATHS, requireClientVersion } from "./middlewares/client-version";
import { handleError, handleNotFound } from "./middlewares/errors";
import { rejectForeignOrigins } from "./middlewares/origin";
import { logRequests } from "./middlewares/request-log";
import { requireAccount } from "./middlewares/session";
import { errorBodySchema } from "./models/error";
import { healthRouter } from "./routes/health";
import { createUsersRouter } from "./routes/users";
import { API_PREFIX, API_TITLE, API_VERSION, OPENAPI_DOC_PATH, OPENAPI_VERSION } from "./utils/openapi";
import { createLogger } from "./utils/logger";
import { RateLimiter } from "./utils/rate-limiter";
import type { Clock } from "./utils/rate-limiter";
import { createRouter } from "./utils/router";

const log = createLogger("init");

/** Largest body of an authentication request, far above any sign-up or sign-in. */
const AUTH_BODY_LIMIT_BYTES = 64 * 1024;

/** Paths of the versioned API, relative to it, that only a signed-in account may call. */
const ACCOUNT_PATHS: readonly string[] = ["/users/*"];

/** Accounts of the server: the database they live in and the settings of authentication. */
export type AccountsConfig = AuthSettings & {
  readonly database: OpenDatabase<Database>;
  /** Limits of the authentication routes; {@link DEFAULT_AUTH_RATE_RULES} by default. */
  readonly rateLimits?: AuthRateRules | undefined;
  /** Clock of the rate limits, `Date.now` by default. */
  readonly now?: Clock | undefined;
};

/** Settings of the application, read from the environment variables. */
export type AppConfig = {
  /** Oldest client version the synchronization routes accept; every version when undefined. */
  readonly minClientVersion?: string | undefined;
  /** Accounts and authentication; without them, the application serves neither `/auth` nor the account routes. */
  readonly accounts?: AccountsConfig | undefined;
};

type Accounts = ServerAuth & {
  readonly config: AccountsConfig;
};

/** Only the routes of the versioned API are written in the OpenAPI document. */
function createApi(config: AppConfig, accounts: Accounts | undefined): OpenAPIHono {
  const api = createRouter();
  const checkClientVersion = requireClientVersion(config.minClientVersion);

  for (const path of VERSIONED_CLIENT_PATHS) {
    api.use(path, checkClientVersion);
  }

  if (accounts !== undefined) {
    const checkSession = requireAccount(accounts.auth);

    for (const path of ACCOUNT_PATHS) {
      api.use(path, checkSession);
    }

    api.route(
      "/",
      createUsersRouter({
        db: accounts.config.database.db,
        writeAccount: accounts.writeAccount,
      }),
    );
  }

  api.openAPIRegistry.register("ErrorBody", errorBodySchema);
  api.doc31(OPENAPI_DOC_PATH, {
    openapi: OPENAPI_VERSION,
    info: {
      title: API_TITLE,
      version: API_VERSION,
    },
  });

  return api;
}

/** Serves better-auth under its prefix, behind the body limit and the rate limits. */
function mountAuth(app: OpenAPIHono, accounts: Accounts): void {
  const { config, auth } = accounts;

  app.use(`${AUTH_PREFIX}/*`, bodyLimit({ maxSize: AUTH_BODY_LIMIT_BYTES }));
  app.use(
    `${AUTH_PREFIX}/*`,
    limitAuthRequests({
      prefix: AUTH_PREFIX,
      rules: config.rateLimits ?? DEFAULT_AUTH_RATE_RULES,
      limiter: new RateLimiter(config.now),
      trustProxy: config.trustProxy,
    }),
  );
  app.on(["GET", "POST"], `${AUTH_PREFIX}/*`, async function handleAuth(c): Promise<Response> {
    return await auth.handler(c.req.raw);
  });
}

/**
 * Builds the whole HTTP application: liveness route, authentication, versioned API and error handlers.
 *
 * Unknown routes, validation errors and thrown errors are all answered with the error body. With accounts, a write
 * from an origin that is not allowed is refused on every route.
 *
 * @param config - Settings of the application; none by default.
 * @returns The Hono application, ready to be served or called through `app.request`.
 */
export function createApp(config: AppConfig = {}): OpenAPIHono {
  const app = createRouter();
  const accounts =
    config.accounts === undefined
      ? undefined
      : {
          ...createAuth(config.accounts.database, config.accounts),
          config: config.accounts,
        };

  app.use("*", logRequests);

  if (accounts !== undefined) {
    app.use("*", rejectForeignOrigins(accounts.config.allowedOrigins));
    mountAuth(app, accounts);
  }

  app.route("/", healthRouter);
  app.route(API_PREFIX, createApi(config, accounts));
  app.notFound(handleNotFound);
  app.onError(handleError);
  log.debug("The application is built.", {
    apiPrefix: API_PREFIX,
    minClientVersion: config.minClientVersion ?? null,
    accounts: accounts !== undefined,
  });

  return app;
}

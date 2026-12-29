import type { OpenAPIHono } from "@hono/zod-openapi";
import { DEFAULT_SERVER_LIMITS } from "@spendid/shared";
import type { ServerLimits } from "@spendid/shared";
import type { Context } from "hono";
import type { Kysely } from "kysely";
import { createAuth } from "./auth/auth";
import { describeAuthRoutes } from "./auth/document";
import {
  AUTH_PREFIX,
  CHANGE_PASSWORD_PATH,
  REVOKE_OTHER_SESSIONS_PATH,
  REVOKE_SESSION_PATH,
  REVOKE_SESSIONS_PATH,
  SIGN_OUT_PATH,
} from "./auth/paths";
import type { AuthSettings, ServerAuth } from "./auth/auth";
import { bodyLimitResolver } from "./body-limits";
import type { OpenDatabase } from "./db/database";
import type { Database } from "./db/schema";
import type { GroupLogListener } from "./models/group-log";
import { DEFAULT_AUTH_RATE_RULES, limitAuthAccounts, limitAuthRequests } from "./middlewares/auth-rate-limit";
import type { AuthRateRules } from "./middlewares/auth-rate-limit";
import { limitRaisedBodies, useBodyLimits } from "./middlewares/body-limit";
import { requireClientVersion } from "./middlewares/client-version";
import { allowWebOrigins } from "./middlewares/cors";
import { handleError, handleNotFound } from "./middlewares/errors";
import { DEFAULT_ACCOUNT_RATE_RULES, limitAccountRequests } from "./middlewares/account-rate-limit";
import type { AccountRateRules } from "./middlewares/account-rate-limit";
import { INVITATION_PATH, requireInvitation } from "./middlewares/invitation";
import { GROUP_IMPORT_PATH, requireMembership, requireOwner } from "./middlewares/membership";
import { ImportAdmission } from "./middlewares/import-admission";
import { readRouteAccess } from "./middlewares/route-access";
import type { RouteAccessReader } from "./middlewares/route-access";
import { rejectNulCharacters } from "./middlewares/nul-characters";
import { rejectForeignOrigins } from "./middlewares/origin";
import { logRequests } from "./middlewares/request-log";
import { sendSecurityHeaders } from "./middlewares/security-headers";
import { checkNamedAccount, identifyAccount, requireAccount } from "./middlewares/session";
import { errorBodySchema } from "./models/error";
import { createArchiveRouter } from "./routes/archive";
import { createAttachmentsRouter } from "./routes/attachments";
import { createAvatarRouter } from "./routes/avatar";
import { createBalancesRouter } from "./routes/balances";
import { createCategoriesRouter } from "./routes/categories";
import { createActivityRouter } from "./routes/activity";
import { createRecentActivityRouter } from "./routes/recent-activity";
import { createChangesRouter } from "./routes/changes";
import { createEventsRouter } from "./routes/events";
import { createGroupExportRouter } from "./routes/group-export";
import { createGroupImportRouter } from "./routes/group-import";
import { createGroupRouter, createGroupsRouter } from "./routes/groups";
import { healthRouter } from "./routes/health";
import { createGroupInvitationRouter, createInvitationsRouter } from "./routes/invitations";
import { createMembersRouter } from "./routes/members";
import { createMutationsRouter } from "./routes/mutations";
import { createParticipantPaymentMethodsRouter } from "./routes/participant-payment-methods";
import { createParticipantsRouter } from "./routes/participants";
import { createPaymentMethodReadsRouter } from "./routes/payment-method-reads";
import { createPaymentMethodsRouter } from "./routes/payment-methods";
import { createReadinessRouter } from "./routes/readiness";
import { listRoutePolicies, readRoutePolicies } from "./routes/route-policy";
import type { MatchedRoutePolicy, RoutePolicyReader } from "./routes/route-policy";
import { createServerInfoRouter } from "./routes/server-info";
import { createSnapshotRouter } from "./routes/snapshot";
import { createUsersRouter } from "./routes/users";
import { serveWebClient } from "./routes/web-client";
import { bothListeners, signalGroupChanges } from "./services/events/group-signals";
import { ignoreLogAdvance } from "./services/groups/log-entries";
import { isSessionLive, liveSessionIdsOf } from "./services/accounts/sessions";
import { MediaFiles } from "./storage/media-files";
import { DEFAULT_IMAGE_ENCODES } from "./images/image-encodes";
import { ConcurrencyLimit } from "./utils/concurrency-limit";
import { API_PREFIX, API_TAGS, API_TITLE, API_VERSION, OPENAPI_DOC_PATH, OPENAPI_VERSION } from "./utils/openapi";
import { createLogger } from "./utils/logger";
import { mergeOpenApiDocuments } from "./utils/openapi-merge";
import { INITIAL_KEY_VERSION, createPaymentMethodKeyRing } from "./payment-methods/payment-method-cipher";
import type { PaymentMethodKeyRing } from "./payment-methods/payment-method-cipher";
import { RateLimiter } from "./utils/rate-limiter";
import { createRouter } from "./utils/router";
import { OpenStreams } from "./utils/shutdown";
import { SSE_END_TIMEOUT_MS, SSE_HEARTBEAT_MS } from "./services/events/sse";
import type { Clock } from "./utils/time";
import { UserStreams } from "./services/events/user-streams";

const log = createLogger("init");

/** Accounts of the server: the database they live in and the settings of authentication. */
export type AccountsConfig = AuthSettings & {
  readonly database: OpenDatabase<Database>;
  /** Folder of the media files (`STORAGE_DIR`): receipt photos, their thumbnails and profile photos. */
  readonly storageDir: string;
  /** Limits of the authentication routes; {@link DEFAULT_AUTH_RATE_RULES} by default. */
  readonly rateLimits?: AuthRateRules | undefined;
  /** Limits of the signed-in accounts, by action; {@link DEFAULT_ACCOUNT_RATE_RULES} by default. */
  readonly accountRateRules?: AccountRateRules | undefined;
  /**
   * Bound of the images re-encoded at once, shared by every upload of the server.
   *
   * {@link DEFAULT_IMAGE_ENCODES} at once by default.
   */
  readonly imageEncodes?: ConcurrencyLimit | undefined;
  /** Clock of the rate limits and of the timestamps the server writes, `Date.now` by default. */
  readonly now?: Clock | undefined;
  /** Media files shared with the jobs; the files of `storageDir` by default. */
  readonly files?: MediaFiles | undefined;
  /** Keys of the payment methods; one key derived from `secret`, of the initial version, by default. */
  readonly paymentMethodKeys?: PaymentMethodKeyRing | undefined;
};

/** Event streams of the accounts. */
type EventsConfig = {
  /** Streams that the shutdown closes; a registry of the application's own by default. */
  readonly openStreams?: OpenStreams | undefined;
  /** Interval between two heartbeats, in milliseconds; {@link SSE_HEARTBEAT_MS} by default. */
  readonly heartbeatMs?: number | undefined;
  /**
   * Open streams by account, which the jobs of the server signal too.
   *
   * The application's own by default, with the default limit of streams per account.
   */
  readonly userStreams?: UserStreams | undefined;
};

/** Settings of the application, read from the environment variables. */
export type AppConfig = {
  /** Oldest client version the synchronization routes accept; every version when undefined. */
  readonly minClientVersion?: string | undefined;
  /** Per-instance limits, from the `LIMIT_*` variables; {@link DEFAULT_SERVER_LIMITS} by default. */
  readonly limits?: ServerLimits | undefined;
  /** Accounts and authentication. */
  readonly accounts: AccountsConfig;
  /** Told after the commit of each write to the log of a group, besides the event streams; nothing by default. */
  readonly onGroupLogAdvanced?: GroupLogListener | undefined;
  /** Event streams; see {@link EventsConfig}. */
  readonly events?: EventsConfig | undefined;
  /** Folder of the build of the web client, served under the paths the server does not answer; none by default. */
  readonly webClientDir?: string | undefined;
};

/** Accounts settings whose defaults are resolved, once, where the application is built. */
type ResolvedAccountsConfig = AccountsConfig & {
  readonly rateLimits: AuthRateRules;
  readonly accountRateRules: AccountRateRules;
};

/** Settings of the application whose defaults are resolved, once, where the application is built. */
type ResolvedAppConfig = AppConfig & { readonly limits: ServerLimits };

type Accounts = ServerAuth & {
  readonly config: ResolvedAccountsConfig;
  /** Open event streams, which every revocation of a session ends. */
  readonly userStreams: UserStreams;
  /** Counter of the limits of the authentication routes, per address and per account. */
  readonly authLimiter: RateLimiter;
};

/** Current time as better-auth dates its sessions: by the system clock, not by the clock of the configuration. */
function sessionClockNow(): number {
  return Date.now();
}

function createAccounts(config: AccountsConfig, events: EventsConfig | undefined): Accounts {
  const userStreams = events?.userStreams ?? new UserStreams();
  const rateLimits = config.rateLimits ?? DEFAULT_AUTH_RATE_RULES;
  const authLimiter = new RateLimiter(config.now);

  async function endRevokedStreams(userId: string): Promise<void> {
    const liveSessionIds = await liveSessionIdsOf(config.database.db, userId, sessionClockNow());
    const endedStreams = userStreams.endRevokedSessions(userId, liveSessionIds);

    log.debug("A session ended; the event streams of the sessions that ended are ending.", { userId, endedStreams });
  }

  return {
    ...createAuth(config.database, config, endRevokedStreams, limitAuthAccounts(rateLimits, authLimiter)),
    config: { ...config, rateLimits, accountRateRules: config.accountRateRules ?? DEFAULT_ACCOUNT_RATE_RULES },
    userStreams,
    authLimiter,
  };
}

/**
 * Tells the event streams, then the listener of the settings, after the commit of a write to a group log.
 *
 * @param db - Database the streams read the memberships from.
 * @param userStreams - Open event streams of the accounts.
 * @param listener - Told after the streams; nothing by default.
 * @returns The listener that the writes of a request and the jobs of the server share.
 */
export function groupLogListener(
  db: Kysely<Database>,
  userStreams: UserStreams,
  listener: GroupLogListener | undefined,
): GroupLogListener {
  return bothListeners(signalGroupChanges(db, userStreams), listener ?? ignoreLogAdvance);
}

function paymentMethodKeysOf(config: AccountsConfig): PaymentMethodKeyRing {
  return (
    config.paymentMethodKeys ?? createPaymentMethodKeyRing({ version: INITIAL_KEY_VERSION, secret: config.secret })
  );
}

function mountAccountRoutes(
  api: OpenAPIHono,
  accounts: Accounts,
  appConfig: ResolvedAppConfig,
  accessOf: RouteAccessReader,
  policyOf: RoutePolicyReader,
): void {
  const { config, userStreams } = accounts;
  const { limits } = appConfig;
  const { db } = config.database;
  const now = config.now ?? Date.now;
  const onGroupLogAdvanced = groupLogListener(db, userStreams, appConfig.onGroupLogAdvanced);
  const groupDependencies = { db, now, onGroupLogAdvanced };
  const files = config.files ?? new MediaFiles(config.storageDir);
  const imageEncodes = config.imageEncodes ?? new ConcurrencyLimit(DEFAULT_IMAGE_ENCODES);
  const paymentMethodDependencies = { ...groupDependencies, keys: paymentMethodKeysOf(config) };

  const accountLimiter = new RateLimiter(now);
  const importAdmission = new ImportAdmission();

  api.use("*", requireAccount(accounts.auth, accessOf));
  api.use("*", requireMembership(db, policyOf));
  api.on("POST", GROUP_IMPORT_PATH, importAdmission.refuseWithoutPlace());
  api.use(
    "*",
    limitAccountRequests((c) => policyOf(c)?.rate, {
      rules: config.accountRateRules,
      limiter: accountLimiter,
      trustProxy: config.trustProxy,
    }),
  );
  api.use(INVITATION_PATH, requireInvitation(db));
  api.on("POST", GROUP_IMPORT_PATH, importAdmission.receiveThenProcess());
  api.use("*", limitRaisedBodies);
  api.use("*", requireOwner(accessOf));
  api.route("/", createUsersRouter({ db, writeAccount: accounts.writeAccount, now, userStreams }));
  api.route("/", createAvatarRouter({ db, files, imageEncodes }));
  api.route("/", createGroupsRouter({ ...groupDependencies, limits }));
  api.route("/", createGroupImportRouter({ ...groupDependencies, limits }));
  api.route("/", createGroupRouter(groupDependencies));
  api.route("/", createGroupInvitationRouter(groupDependencies));
  api.route("/", createMembersRouter(groupDependencies));
  api.route("/", createArchiveRouter(groupDependencies));
  api.route("/", createParticipantsRouter(groupDependencies));
  api.route("/", createCategoriesRouter(groupDependencies));
  api.route("/", createBalancesRouter(groupDependencies));
  api.route("/", createChangesRouter(groupDependencies));
  api.route("/", createActivityRouter(groupDependencies));
  api.route("/", createRecentActivityRouter({ db }));
  api.route("/", createSnapshotRouter(groupDependencies));
  api.route("/", createGroupExportRouter(groupDependencies));
  api.route("/", createPaymentMethodsRouter(paymentMethodDependencies));
  api.route("/", createPaymentMethodReadsRouter(paymentMethodDependencies));
  api.route("/", createParticipantPaymentMethodsRouter(paymentMethodDependencies));
  api.route("/", createMutationsRouter({ ...groupDependencies, limits }));
  api.route("/", createAttachmentsRouter({ ...groupDependencies, limits, files, imageEncodes }));
  api.route("/", createInvitationsRouter({ ...groupDependencies, limits }));
  api.route(
    "/",
    createEventsRouter({
      userStreams,
      openStreams: appConfig.events?.openStreams ?? new OpenStreams(),
      heartbeatMs: appConfig.events?.heartbeatMs ?? SSE_HEARTBEAT_MS,
      isSessionLive: async (sessionId) => await isSessionLive(db, sessionId, sessionClockNow()),
      endTimeoutMs: SSE_END_TIMEOUT_MS,
    }),
  );
}

/** Settings of the OpenAPI document, besides its paths and schemas. */
const OPENAPI_DOCUMENT_SETTINGS = {
  openapi: OPENAPI_VERSION,
  info: { title: API_TITLE, version: API_VERSION },
  tags: Object.values(API_TAGS),
};

/**
 * Serves the OpenAPI document: the routes of the versioned API, then the authentication routes that the clients call.
 *
 * better-auth serves the latter outside the versioned API; their descriptions add no route to it.
 */
function serveOpenApiDocument(api: OpenAPIHono): void {
  const authRoutes = describeAuthRoutes();

  api.openAPIRegistry.register("ErrorBody", errorBodySchema);
  api.get(OPENAPI_DOC_PATH, function serveDocument(c): Response {
    return c.json(
      mergeOpenApiDocuments(
        api.getOpenAPI31Document(OPENAPI_DOCUMENT_SETTINGS),
        authRoutes.getOpenAPI31Document(OPENAPI_DOCUMENT_SETTINGS),
      ),
    );
  });
}

/** Reads the policies at the first request, so that the routes mounted after the application is built count too. */
function readLazily(app: OpenAPIHono): RoutePolicyReader {
  let reader: RoutePolicyReader | undefined;

  return function policyOfRequest(c: Context): MatchedRoutePolicy | undefined {
    reader ??= readRoutePolicies(app);

    return reader(c);
  };
}

function createApi(
  config: ResolvedAppConfig,
  accounts: Accounts,
  accessOf: RouteAccessReader,
  policyOf: RoutePolicyReader,
): OpenAPIHono {
  const api = createRouter();

  api.use("*", requireClientVersion(config.minClientVersion, policyOf));

  mountAccountRoutes(api, accounts, config, accessOf, policyOf);

  // Mounted after the middlewares of the account routes, so that the request log names its own pattern.
  api.route(
    "/",
    createServerInfoRouter({
      registration: accounts.config.registration.mode,
      sendsEmails: accounts.config.mailer !== undefined,
      limits: config.limits,
      minClientVersion: config.minClientVersion,
    }),
  );

  serveOpenApiDocument(api);

  return api;
}

/**
 * Serves better-auth under its prefix, behind the rate limits.
 *
 * The routes that change the account of the session go through the session check first, which refuses a request meant
 * for another account. A password change is also limited per account, which its body does not name, so that a stolen
 * session cannot guess the password at will.
 */
function mountAuth(app: OpenAPIHono, accounts: Accounts): void {
  const { config, auth, authLimiter: limiter } = accounts;

  app.use(
    `${AUTH_PREFIX}/*`,
    limitAuthRequests({
      prefix: AUTH_PREFIX,
      rules: config.rateLimits,
      limiter,
      trustProxy: config.trustProxy,
    }),
  );
  app.on(
    "POST",
    [CHANGE_PASSWORD_PATH, REVOKE_SESSION_PATH, REVOKE_OTHER_SESSIONS_PATH, REVOKE_SESSIONS_PATH].map(
      (path) => `${AUTH_PREFIX}${path}`,
    ),
    identifyAccount(auth),
  );
  app.on("POST", `${AUTH_PREFIX}${SIGN_OUT_PATH}`, checkNamedAccount(auth));
  app.on(
    "POST",
    `${AUTH_PREFIX}${CHANGE_PASSWORD_PATH}`,
    limitAccountRequests(() => "change-password", {
      rules: config.accountRateRules,
      limiter,
      trustProxy: config.trustProxy,
    }),
  );
  app.on(["GET", "POST"], `${AUTH_PREFIX}/*`, async function handleAuth(c): Promise<Response> {
    return await auth.handler(c.req.raw);
  });
}

/**
 * Builds the whole HTTP application: health routes, authentication, versioned API, web client and error handlers.
 *
 * Unknown routes, validation errors and thrown errors are all answered with the error body. Every body is limited:
 * to 1 MiB, or to the limit that the policy of its route names. Every response carries the security headers.
 * The allowed origins may call every route from a browser, and a write from any other is refused.
 *
 * @param config - Settings of the application.
 * @returns The Hono application, ready to be served or called through `app.request`.
 */
export function createApp(appConfig: AppConfig): OpenAPIHono {
  const config: ResolvedAppConfig = { ...appConfig, limits: appConfig.limits ?? DEFAULT_SERVER_LIMITS };
  const app = createRouter();
  const policyOf = readLazily(app);
  const accounts = createAccounts(config.accounts, config.events);

  app.use("*", logRequests);
  app.use("*", sendSecurityHeaders);

  // Installed before every check, so that a web client of an allowed origin can read their refusals too.
  app.use("*", allowWebOrigins(accounts.config.allowedOrigins));

  app.use("*", rejectNulCharacters);
  useBodyLimits(app, bodyLimitResolver(config.limits, policyOf));

  app.use("*", rejectForeignOrigins(accounts.config.allowedOrigins));
  mountAuth(app, accounts);

  app.route("/", healthRouter);
  app.route("/", createReadinessRouter({ database: config.accounts.database }));
  app.route(API_PREFIX, createApi(config, accounts, readRouteAccess(app, policyOf), policyOf));

  if (config.webClientDir !== undefined) {
    serveWebClient(app, config.webClientDir);
  }

  // Throws at startup on a route declared without its policy, which the lazy reader would only do at a request.
  listRoutePolicies(app);
  app.notFound(handleNotFound);
  app.onError(handleError);
  log.debug("The application is built.", { apiPrefix: API_PREFIX, minClientVersion: config.minClientVersion ?? null });

  return app;
}

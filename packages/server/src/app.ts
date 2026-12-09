import type { OpenAPIHono } from "@hono/zod-openapi";
import { DEFAULT_SERVER_LIMITS } from "@spendid/shared";
import type { ServerLimits } from "@spendid/shared";
import type { MiddlewareHandler } from "hono";
import { AUTH_PREFIX, createAuth } from "./auth/auth";
import { CHANGE_PASSWORD_PATH } from "./auth/paths";
import type { AuthSettings, ServerAuth } from "./auth/auth";
import { bodyLimitResolver } from "./body-limits";
import type { OpenDatabase } from "./db/database";
import type { Database } from "./db/schema";
import type { GroupLogListener } from "./models/group-log";
import { DEFAULT_AUTH_RATE_RULES, limitAuthRequests } from "./middlewares/auth-rate-limit";
import type { AuthRateRules } from "./middlewares/auth-rate-limit";
import { limitRaisedBodies, useBodyLimits } from "./middlewares/body-limit";
import { VERSIONED_CLIENT_PATHS, requireClientVersion } from "./middlewares/client-version";
import { allowWebOrigins } from "./middlewares/cors";
import { handleError, handleNotFound } from "./middlewares/errors";
import {
  DEFAULT_EXPORT_RATE_RULE,
  DEFAULT_IMPORT_RATE_RULE,
  DEFAULT_JOIN_RATE_RULE,
  DEFAULT_PASSWORD_CHANGE_RATE_RULE,
  DEFAULT_UPLOAD_RATE_RULE,
  limitAccountRequests,
} from "./middlewares/account-rate-limit";
import type { AccountRateRule } from "./middlewares/account-rate-limit";
import { INVITATION_PATH, JOIN_PATH, requireInvitation } from "./middlewares/invitation";
import { GROUP_IMPORT_PATH, requireMembership, requireOwner } from "./middlewares/membership";
import { readRouteAccess } from "./middlewares/route-access";
import type { RouteAccessReader } from "./middlewares/route-access";
import { rejectNulCharacters } from "./middlewares/nul-characters";
import { rejectForeignOrigins } from "./middlewares/origin";
import { logRequests } from "./middlewares/request-log";
import { sendSecurityHeaders } from "./middlewares/security-headers";
import { identifyAccount, requireAccount } from "./middlewares/session";
import { errorBodySchema } from "./models/error";
import { createArchiveRouter } from "./routes/archive";
import { ATTACHMENT_UPLOAD_PATH, createAttachmentsRouter } from "./routes/attachments";
import { AVATAR_PATH, createAvatarRouter } from "./routes/avatar";
import { createBalancesRouter } from "./routes/balances";
import { createCategoriesRouter } from "./routes/categories";
import { createActivityRouter } from "./routes/activity";
import { createRecentActivityRouter } from "./routes/recent-activity";
import { createChangesRouter } from "./routes/changes";
import { createEventsRouter } from "./routes/events";
import { GROUP_EXPORT_PATHS, createGroupExportRouter } from "./routes/group-export";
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
import { readRoutePolicies } from "./routes/route-policy";
import type { RoutePolicyReader } from "./routes/route-policy";
import { createServerInfoRouter } from "./routes/server-info";
import { createSnapshotRouter } from "./routes/snapshot";
import { ACCOUNT_EXPORT_PATH, createUsersRouter } from "./routes/users";
import { signalGroupChanges } from "./services/group-signals";
import { ignoreLogAdvance } from "./services/log-entries";
import { isSessionLive, liveSessionIdsOf } from "./services/sessions";
import { MediaFiles } from "./storage/media-files";
import { DEFAULT_IMAGE_ENCODES } from "./images/image-encodes";
import { ConcurrencyLimit } from "./utils/concurrency-limit";
import { API_PREFIX, API_TAGS, API_TITLE, API_VERSION, OPENAPI_DOC_PATH, OPENAPI_VERSION } from "./utils/openapi";
import { createLogger } from "./utils/logger";
import { INITIAL_KEY_VERSION, createPaymentMethodKeyRing } from "./utils/payment-method-cipher";
import type { PaymentMethodKeyRing } from "./utils/payment-method-cipher";
import { RateLimiter } from "./utils/rate-limiter";
import { createRouter } from "./utils/router";
import { OpenStreams } from "./utils/shutdown";
import { SSE_END_TIMEOUT_MS, SSE_HEARTBEAT_MS } from "./utils/sse";
import type { Clock } from "./utils/time";
import { UserStreams } from "./utils/user-streams";

const log = createLogger("init");

/** Accounts of the server: the database they live in and the settings of authentication. */
export type AccountsConfig = AuthSettings & {
  readonly database: OpenDatabase<Database>;
  /** Folder of the media files (`STORAGE_DIR`): receipt photos, their thumbnails and profile photos. */
  readonly storageDir: string;
  /** Limits of the authentication routes; {@link DEFAULT_AUTH_RATE_RULES} by default. */
  readonly rateLimits?: AuthRateRules | undefined;
  /** Limits of the joins through an invitation link; {@link DEFAULT_JOIN_RATE_RULE} by default. */
  readonly joinRateRule?: AccountRateRule | undefined;
  /** Limits of the imports of a group; {@link DEFAULT_IMPORT_RATE_RULE} by default. */
  readonly importRateRule?: AccountRateRule | undefined;
  /** Limits of the password changes; {@link DEFAULT_PASSWORD_CHANGE_RATE_RULE} by default. */
  readonly passwordChangeRateRule?: AccountRateRule | undefined;
  /** Limits of the exports of a group or an account; {@link DEFAULT_EXPORT_RATE_RULE} by default. */
  readonly exportRateRule?: AccountRateRule | undefined;
  /** Limits of the uploads of images; {@link DEFAULT_UPLOAD_RATE_RULE} by default. */
  readonly uploadRateRule?: AccountRateRule | undefined;
  /**
   * Bound of the images re-encoded at once, shared by every upload of the server.
   *
   * {@link DEFAULT_IMAGE_ENCODES} at once by default.
   */
  readonly imageEncodes?: ConcurrencyLimit | undefined;
  /** Clock of the rate limits and of the timestamps the server writes, `Date.now` by default. */
  readonly now?: Clock | undefined;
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
  /**
   * Accounts and authentication.
   *
   * Without them, the application serves neither `/auth` nor the account routes, and `/v1/server` says that
   * registration is closed.
   */
  readonly accounts?: AccountsConfig | undefined;
  /** Told after the commit of each write to the log of a group, besides the event streams; nothing by default. */
  readonly onGroupLogAdvanced?: GroupLogListener | undefined;
  /** Event streams; see {@link EventsConfig}. */
  readonly events?: EventsConfig | undefined;
};

type Accounts = ServerAuth & {
  readonly config: AccountsConfig;
  /** Open event streams, which every revocation of a session ends. */
  readonly userStreams: UserStreams;
};

function createAccounts(config: AccountsConfig, events: EventsConfig | undefined): Accounts {
  const userStreams = events?.userStreams ?? new UserStreams();

  return {
    ...createAuth(config.database, config, async function endRevokedStreams(userId): Promise<void> {
      // better-auth dates its sessions by the system clock, not by the clock of the configuration.
      const liveSessionIds = await liveSessionIdsOf(config.database.db, userId, Date.now());

      log.debug("A session ended; the event streams of the sessions that ended are ending.", {
        userId,
        endedStreams: userStreams.endRevokedSessions(userId, liveSessionIds),
      });
    }),
    config,
    userStreams,
  };
}

/** Tells the event streams, then the listener of the configuration, that the log of a group moved on. */
function bothListeners(signal: GroupLogListener, configured: GroupLogListener): GroupLogListener {
  return function announceToBoth(groupId: string, lastSeq: number, formerMemberIds?: readonly string[]): void {
    signal(groupId, lastSeq, formerMemberIds);
    configured(groupId, lastSeq, formerMemberIds);
  };
}

function paymentMethodKeysOf(config: AccountsConfig): PaymentMethodKeyRing {
  return (
    config.paymentMethodKeys ??
    createPaymentMethodKeyRing({
      version: INITIAL_KEY_VERSION,
      secret: config.secret,
    })
  );
}

function useOnPaths(api: OpenAPIHono, paths: readonly string[], middleware: MiddlewareHandler): void {
  for (const path of paths) {
    api.use(path, middleware);
  }
}

/**
 * Serves the routes of the signed-in account, behind the session check.
 *
 * The routes of a group also need a member of it, and the routes of an invitation link its current token; both checks
 * run after the session check, so that a request without a session gets 401 before anything is read of the group.
 * The rate limit of the joins runs before the check of the token, so that an unknown token counts too; those of the
 * exports and of the uploads of images run behind the membership check. A body sent in chunks to a route whose limit
 * is above the default is only read behind all these checks.
 */
function mountAccountRoutes(
  api: OpenAPIHono,
  accounts: Accounts,
  appConfig: AppConfig,
  accessOf: RouteAccessReader,
): void {
  const { config, userStreams } = accounts;
  const limits = appConfig.limits ?? DEFAULT_SERVER_LIMITS;
  const { db } = config.database;
  const now = config.now ?? Date.now;
  const onGroupLogAdvanced = bothListeners(
    signalGroupChanges(db, userStreams),
    appConfig.onGroupLogAdvanced ?? ignoreLogAdvance,
  );
  const groupDependencies = {
    db,
    now,
    onGroupLogAdvanced,
  };
  const files = new MediaFiles(config.storageDir);
  const imageEncodes = config.imageEncodes ?? new ConcurrencyLimit(DEFAULT_IMAGE_ENCODES);
  const paymentMethodDependencies = {
    ...groupDependencies,
    keys: paymentMethodKeysOf(config),
  };

  const accountLimiter = new RateLimiter(now);

  api.use("*", requireAccount(accounts.auth, accessOf));
  api.use("*", requireMembership(db, accessOf));
  api.on(
    "POST",
    JOIN_PATH,
    limitAccountRequests("join", {
      rule: config.joinRateRule ?? DEFAULT_JOIN_RATE_RULE,
      limiter: accountLimiter,
      trustProxy: config.trustProxy,
    }),
  );
  api.on(
    "POST",
    GROUP_IMPORT_PATH,
    limitAccountRequests("import", {
      rule: config.importRateRule ?? DEFAULT_IMPORT_RATE_RULE,
      limiter: accountLimiter,
      trustProxy: config.trustProxy,
    }),
  );
  api.on(
    "GET",
    [ACCOUNT_EXPORT_PATH, ...GROUP_EXPORT_PATHS],
    limitAccountRequests("export", {
      rule: config.exportRateRule ?? DEFAULT_EXPORT_RATE_RULE,
      limiter: accountLimiter,
      trustProxy: config.trustProxy,
    }),
  );

  const limitUploads = limitAccountRequests("upload", {
    rule: config.uploadRateRule ?? DEFAULT_UPLOAD_RATE_RULE,
    limiter: accountLimiter,
    trustProxy: config.trustProxy,
  });

  api.on("POST", ATTACHMENT_UPLOAD_PATH, limitUploads);
  api.on("PUT", AVATAR_PATH, limitUploads);
  api.use(INVITATION_PATH, requireInvitation(db));
  api.use("*", limitRaisedBodies);
  api.use("*", requireOwner(accessOf));
  api.route(
    "/",
    createUsersRouter({
      db,
      writeAccount: accounts.writeAccount,
      now,
      userStreams,
    }),
  );
  api.route(
    "/",
    createAvatarRouter({
      db,
      files,
      imageEncodes,
    }),
  );
  api.route("/", createGroupsRouter(groupDependencies));
  api.route(
    "/",
    createGroupImportRouter({
      ...groupDependencies,
      limits,
    }),
  );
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
  api.route(
    "/",
    createMutationsRouter({
      ...groupDependencies,
      limits,
    }),
  );
  api.route(
    "/",
    createAttachmentsRouter({
      ...groupDependencies,
      limits,
      files,
      imageEncodes,
    }),
  );
  api.route(
    "/",
    createInvitationsRouter({
      ...groupDependencies,
      limits,
    }),
  );
  api.route(
    "/",
    createEventsRouter({
      userStreams,
      openStreams: appConfig.events?.openStreams ?? new OpenStreams(),
      heartbeatMs: appConfig.events?.heartbeatMs ?? SSE_HEARTBEAT_MS,
      // better-auth dates its sessions by the system clock, not by the clock of the configuration.
      isSessionLive: async (sessionId) => await isSessionLive(db, sessionId, Date.now()),
      endTimeoutMs: SSE_END_TIMEOUT_MS,
    }),
  );
}

/** Only the routes of the versioned API are written in the OpenAPI document. */
function serveOpenApiDocument(api: OpenAPIHono): void {
  api.openAPIRegistry.register("ErrorBody", errorBodySchema);
  api.doc31(OPENAPI_DOC_PATH, {
    openapi: OPENAPI_VERSION,
    info: {
      title: API_TITLE,
      version: API_VERSION,
    },
    tags: Object.values(API_TAGS),
  });
}

function createApi(config: AppConfig, accounts: Accounts | undefined, accessOf: RouteAccessReader): OpenAPIHono {
  const api = createRouter();

  useOnPaths(api, VERSIONED_CLIENT_PATHS, requireClientVersion(config.minClientVersion));

  if (accounts !== undefined) {
    mountAccountRoutes(api, accounts, config, accessOf);
  }

  // Mounted after the middlewares of the account routes, so that the request log names its own pattern.
  api.route(
    "/",
    createServerInfoRouter({
      registration: accounts?.config.registration.mode ?? "closed",
      limits: config.limits ?? DEFAULT_SERVER_LIMITS,
      minClientVersion: config.minClientVersion,
    }),
  );

  serveOpenApiDocument(api);

  return api;
}

/**
 * Serves better-auth under its prefix, behind the rate limits.
 *
 * A password change is limited per account, which its body does not name: it goes through the session check first,
 * so that a request without a session gets 401 and a stolen session cannot guess the password at will.
 */
function mountAuth(app: OpenAPIHono, accounts: Accounts): void {
  const { config, auth } = accounts;
  const limiter = new RateLimiter(config.now);

  app.use(
    `${AUTH_PREFIX}/*`,
    limitAuthRequests({
      prefix: AUTH_PREFIX,
      rules: config.rateLimits ?? DEFAULT_AUTH_RATE_RULES,
      limiter,
      trustProxy: config.trustProxy,
    }),
  );
  app.on(
    "POST",
    `${AUTH_PREFIX}${CHANGE_PASSWORD_PATH}`,
    identifyAccount(auth),
    limitAccountRequests("change-password", {
      rule: config.passwordChangeRateRule ?? DEFAULT_PASSWORD_CHANGE_RATE_RULE,
      limiter,
      trustProxy: config.trustProxy,
    }),
  );
  app.on(["GET", "POST"], `${AUTH_PREFIX}/*`, async function handleAuth(c): Promise<Response> {
    return await auth.handler(c.req.raw);
  });
}

/**
 * Builds the whole HTTP application: liveness and readiness routes, authentication, versioned API and error handlers.
 *
 * Unknown routes, validation errors and thrown errors are all answered with the error body. Every body is limited:
 * to 1 MiB, or to the limit that the policy of its route names. Every response carries the security headers.
 * With accounts, the allowed origins may call every route from a browser, and a write from any other is refused.
 *
 * @param config - Settings of the application; none by default.
 * @returns The Hono application, ready to be served or called through `app.request`.
 */
export function createApp(config: AppConfig = {}): OpenAPIHono {
  const app = createRouter();
  let policyOf: RoutePolicyReader | undefined;
  const accounts = config.accounts === undefined ? undefined : createAccounts(config.accounts, config.events);

  app.use("*", logRequests);
  app.use("*", sendSecurityHeaders);

  // Installed before every check, so that a web client of an allowed origin can read their refusals too.
  if (accounts !== undefined) {
    app.use("*", allowWebOrigins(accounts.config.allowedOrigins));
  }

  app.use("*", rejectNulCharacters);
  useBodyLimits(
    app,
    bodyLimitResolver(config.limits ?? DEFAULT_SERVER_LIMITS, () => policyOf),
  );

  if (accounts !== undefined) {
    app.use("*", rejectForeignOrigins(accounts.config.allowedOrigins));
    mountAuth(app, accounts);
  }

  app.route("/", healthRouter);
  app.route("/", createReadinessRouter({ database: config.accounts?.database }));
  app.route(API_PREFIX, createApi(config, accounts, readRouteAccess(app)));
  // Throws at startup on a route declared without its policy; the body limits read the policies from then on.
  policyOf = readRoutePolicies(app);
  app.notFound(handleNotFound);
  app.onError(handleError);
  log.debug("The application is built.", {
    apiPrefix: API_PREFIX,
    minClientVersion: config.minClientVersion ?? null,
    accounts: accounts !== undefined,
  });

  return app;
}

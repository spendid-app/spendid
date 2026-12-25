import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono, RouteConfig, z } from "@hono/zod-openapi";
import {
  authErrorBodySchema,
  authSessionSchema,
  authStatusSchema,
  passwordChangeSchema,
  passwordResetRequestSchema,
  passwordResetSchema,
  sessionRevocationSchema,
  sessionTokenSchema,
  signInSchema,
  signOutResultSchema,
  signUpRequestSchema,
  signUpResultSchema,
  verificationRequestSchema,
} from "../models/auth";
import {
  accountMismatchResponse,
  foreignOriginResponse,
  payloadTooLargeResponse,
  rateLimitedResponse,
  unauthenticatedResponse,
} from "../routes/responses";
import { API_TAGS } from "../utils/openapi";
import { createRouter } from "../utils/router";
import {
  AUTH_PREFIX,
  CHANGE_PASSWORD_PATH,
  LIST_SESSIONS_PATH,
  REQUEST_PASSWORD_RESET_PATH,
  RESET_PASSWORD_PATH,
  REVOKE_OTHER_SESSIONS_PATH,
  REVOKE_SESSION_PATH,
  SEND_VERIFICATION_EMAIL_PATH,
  SIGN_IN_PATH,
  SIGN_OUT_PATH,
  SIGN_UP_PATH,
} from "./paths";

/**
 * Server of the authentication routes: the root of the instance, where better-auth serves them, not `/v1`.
 *
 * A client that reads it calls them on the origin of the instance; one that does not passes that origin itself.
 */
const AUTH_SERVERS = [{ url: "/", description: "Root of the instance: the authentication routes are outside /v1." }];

type ZodSchema = z.ZodType;

type JsonMediaType<S extends ZodSchema> = {
  readonly schema: S;
};

type JsonContent<S extends ZodSchema> = {
  readonly "application/json": JsonMediaType<S>;
};

type JsonResponse = {
  readonly description: string;
  readonly content: JsonContent<ZodSchema>;
};

function jsonContent<S extends ZodSchema>(schema: S): JsonContent<S> {
  return { "application/json": { schema } };
}

function authError(description: string): JsonResponse {
  return { description, content: jsonContent(authErrorBodySchema) };
}

function jsonBody(schema: ZodSchema): NonNullable<RouteConfig["request"]> {
  return { body: { required: true, content: jsonContent(schema) } };
}

const invalidInputResponse = authError(
  "A field is missing or invalid (code invalid_request, VALIDATION_ERROR, INVALID_EMAIL, PASSWORD_TOO_SHORT or " +
    "PASSWORD_TOO_LONG).",
);

const signUpRoute = createRoute({
  method: "post",
  path: `${AUTH_PREFIX}${SIGN_UP_PATH}`,
  operationId: "signUp",
  summary: "Create an account",
  description:
    "Creates an account with an e-mail address and a password, if the registration mode of the instance lets it in. " +
    "When the server sends e-mails, the account confirms its address first and no session opens, and an address " +
    "already used answers the same, so that it does not tell which addresses have an account. Otherwise the session " +
    "opens at once: a session cookie for a browser, the token in set-auth-token for an app.",
  tags: [API_TAGS.authentication.name],
  servers: AUTH_SERVERS,
  request: jsonBody(signUpRequestSchema),
  responses: {
    200: { description: "The account is created.", content: jsonContent(signUpResultSchema) },
    400: invalidInputResponse,
    403: authError(
      "The registration mode refuses the account (code forbidden), callbackURL is a page of an origin that is not " +
        "allowed (code INVALID_CALLBACK_URL), or the request comes from one (code origin_not_allowed).",
    ),
    413: payloadTooLargeResponse,
    422: authError(
      "An account already uses this address, on a server that sends no e-mails (code " +
        "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL).",
    ),
    429: rateLimitedResponse,
  },
});

const signInRoute = createRoute({
  method: "post",
  path: `${AUTH_PREFIX}${SIGN_IN_PATH}`,
  operationId: "signIn",
  summary: "Sign in",
  description:
    "Opens a session with an e-mail address and a password: a session cookie for a browser, the token in " +
    "set-auth-token for an app. Signing in cancels a pending deletion of the account.",
  tags: [API_TAGS.authentication.name],
  servers: AUTH_SERVERS,
  request: jsonBody(signInSchema),
  responses: {
    200: { description: "The session is open.", content: jsonContent(sessionTokenSchema) },
    400: invalidInputResponse,
    401: authError("Unknown address or wrong password (code INVALID_EMAIL_OR_PASSWORD)."),
    403: authError(
      "The account has not confirmed its address yet (code EMAIL_NOT_VERIFIED), or the request comes from an origin " +
        "that is not allowed (code origin_not_allowed).",
    ),
    413: payloadTooLargeResponse,
    429: rateLimitedResponse,
  },
});

const signOutRoute = createRoute({
  method: "post",
  path: `${AUTH_PREFIX}${SIGN_OUT_PATH}`,
  operationId: "signOut",
  summary: "Sign out",
  description: "Ends the session of the request, which also ends the event stream of its device.",
  tags: [API_TAGS.authentication.name],
  servers: AUTH_SERVERS,
  responses: {
    200: { description: "The session is over, or there was none.", content: jsonContent(signOutResultSchema) },
    403: foreignOriginResponse,
    412: accountMismatchResponse,
  },
});

const requestPasswordResetRoute = createRoute({
  method: "post",
  path: `${AUTH_PREFIX}${REQUEST_PASSWORD_RESET_PATH}`,
  operationId: "requestPasswordReset",
  summary: "Ask for a password reset",
  description:
    "Sends a link to reset the password to the address, only when the server sends e-mails. It answers the same " +
    "whether the address has an account or not.",
  tags: [API_TAGS.authentication.name],
  servers: AUTH_SERVERS,
  request: jsonBody(passwordResetRequestSchema),
  responses: {
    200: { description: "The link is sent if the address has an account.", content: jsonContent(authStatusSchema) },
    400: authError("A field is invalid, or the server sends no e-mails (code VALIDATION_ERROR or INVALID_EMAIL)."),
    403: authError(
      "redirectTo is a page of an origin that is not allowed (code INVALID_REDIRECT_URL), or the request comes from " +
        "one (code origin_not_allowed).",
    ),
    413: payloadTooLargeResponse,
    429: rateLimitedResponse,
  },
});

const resetPasswordRoute = createRoute({
  method: "post",
  path: `${AUTH_PREFIX}${RESET_PASSWORD_PATH}`,
  operationId: "resetPassword",
  summary: "Reset the password",
  description: "Sets a new password from the token of a reset link. Every session of the account ends.",
  tags: [API_TAGS.authentication.name],
  servers: AUTH_SERVERS,
  request: jsonBody(passwordResetSchema),
  responses: {
    200: { description: "The password is changed.", content: jsonContent(authStatusSchema) },
    400: authError(
      "The token is unknown or expired (code INVALID_TOKEN), or the password is invalid (code PASSWORD_TOO_SHORT or " +
        "PASSWORD_TOO_LONG).",
    ),
    403: foreignOriginResponse,
    413: payloadTooLargeResponse,
    429: rateLimitedResponse,
  },
});

const noSessionResponse = authError("No valid session or token (code UNAUTHORIZED or unauthenticated).");

const changePasswordRoute = createRoute({
  method: "post",
  path: `${AUTH_PREFIX}${CHANGE_PASSWORD_PATH}`,
  operationId: "changePassword",
  summary: "Change the password",
  description:
    "Sets a new password for the signed-in account. Every session of the account ends and a new one opens for the " +
    "request: a session cookie for a browser, the token in set-auth-token for an app.",
  tags: [API_TAGS.authentication.name],
  servers: AUTH_SERVERS,
  request: jsonBody(passwordChangeSchema),
  responses: {
    200: { description: "The password is changed.", content: jsonContent(sessionTokenSchema) },
    400: authError(
      "The current password is wrong (code INVALID_PASSWORD), or the new one is invalid (code PASSWORD_TOO_SHORT or " +
        "PASSWORD_TOO_LONG).",
    ),
    401: unauthenticatedResponse,
    403: foreignOriginResponse,
    412: accountMismatchResponse,
    413: payloadTooLargeResponse,
    429: rateLimitedResponse,
  },
});

const sendVerificationEmailRoute = createRoute({
  method: "post",
  path: `${AUTH_PREFIX}${SEND_VERIFICATION_EMAIL_PATH}`,
  operationId: "sendVerificationEmail",
  summary: "Send the verification link",
  description: "Sends the link that confirms an address again, only when the server sends e-mails.",
  tags: [API_TAGS.authentication.name],
  servers: AUTH_SERVERS,
  request: jsonBody(verificationRequestSchema),
  responses: {
    200: { description: "The link is sent if the address waits for it.", content: jsonContent(authStatusSchema) },
    400: authError(
      "A field is invalid, the server sends no e-mails, or the address of the signed-in account is another one or is " +
        "already confirmed.",
    ),
    403: authError(
      "callbackURL is a page of an origin that is not allowed (code INVALID_CALLBACK_URL), or the request comes from " +
        "one (code origin_not_allowed).",
    ),
    413: payloadTooLargeResponse,
    429: rateLimitedResponse,
  },
});

const listSessionsRoute = createRoute({
  method: "get",
  path: `${AUTH_PREFIX}${LIST_SESSIONS_PATH}`,
  operationId: "listSessions",
  summary: "List the sessions",
  description: "The open sessions of the signed-in account, one for each device or browser signed in.",
  tags: [API_TAGS.authentication.name],
  servers: AUTH_SERVERS,
  responses: {
    200: { description: "The sessions of the account.", content: jsonContent(authSessionSchema.array()) },
    401: noSessionResponse,
  },
});

const revokeSessionRoute = createRoute({
  method: "post",
  path: `${AUTH_PREFIX}${REVOKE_SESSION_PATH}`,
  operationId: "revokeSession",
  summary: "End a session",
  description: "Ends one session of the signed-in account, which also ends the event stream of its device.",
  tags: [API_TAGS.authentication.name],
  servers: AUTH_SERVERS,
  request: jsonBody(sessionRevocationSchema),
  responses: {
    200: { description: "The session is over, or was not one of the account.", content: jsonContent(authStatusSchema) },
    400: invalidInputResponse,
    401: noSessionResponse,
    403: foreignOriginResponse,
    412: accountMismatchResponse,
    413: payloadTooLargeResponse,
  },
});

const revokeOtherSessionsRoute = createRoute({
  method: "post",
  path: `${AUTH_PREFIX}${REVOKE_OTHER_SESSIONS_PATH}`,
  operationId: "revokeOtherSessions",
  summary: "End the other sessions",
  description: "Ends every session of the signed-in account but that of the request.",
  tags: [API_TAGS.authentication.name],
  servers: AUTH_SERVERS,
  responses: {
    200: { description: "The other sessions are over.", content: jsonContent(authStatusSchema) },
    401: noSessionResponse,
    403: foreignOriginResponse,
    412: accountMismatchResponse,
  },
});

/** Routes of better-auth that the clients call or will call, the only ones the OpenAPI document describes. */
const DESCRIBED_AUTH_ROUTES = [
  signUpRoute,
  signInRoute,
  signOutRoute,
  requestPasswordResetRoute,
  resetPasswordRoute,
  changePasswordRoute,
  sendVerificationEmailRoute,
  listSessionsRoute,
  revokeSessionRoute,
  revokeOtherSessionsRoute,
];

/**
 * Describes the routes of better-auth that the clients call, for the OpenAPI document only.
 *
 * better-auth serves them; the router returned is never mounted, so that describing them adds no route and no policy.
 *
 * @returns A router whose registry holds the descriptions.
 */
export function describeAuthRoutes(): OpenAPIHono {
  const router = createRouter();

  for (const route of DESCRIBED_AUTH_ROUTES) {
    router.openAPIRegistry.registerPath(route);
  }

  return router;
}

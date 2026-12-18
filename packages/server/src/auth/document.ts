import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono, RouteConfig, z } from "@hono/zod-openapi";
import {
  authErrorBodySchema,
  authStatusSchema,
  passwordResetRequestSchema,
  passwordResetSchema,
  sessionTokenSchema,
  signInSchema,
  signOutResultSchema,
  signUpRequestSchema,
  signUpResultSchema,
} from "../models/auth";
import {
  errorResponse,
  foreignOriginResponse,
  payloadTooLargeResponse,
  rateLimitedResponse,
} from "../routes/responses";
import { API_TAGS } from "../utils/openapi";
import { createRouter } from "../utils/router";
import {
  AUTH_PREFIX,
  REQUEST_PASSWORD_RESET_PATH,
  RESET_PASSWORD_PATH,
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

type JsonResponse = {
  readonly description: string;
  readonly content: { readonly "application/json": { readonly schema: ZodSchema } };
};

function jsonContent<S extends ZodSchema>(schema: S): { readonly "application/json": { readonly schema: S } } {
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
    "When the server sends e-mails, the account confirms its address first and no session opens; otherwise the " +
    "session opens at once: a session cookie for a browser, the token in set-auth-token for an app.",
  tags: [API_TAGS.authentication.name],
  servers: AUTH_SERVERS,
  request: jsonBody(signUpRequestSchema),
  responses: {
    200: { description: "The account is created.", content: jsonContent(signUpResultSchema) },
    400: invalidInputResponse,
    403: errorResponse(
      "The registration mode refuses the account, or the request comes from an origin that is not allowed " +
        "(code forbidden).",
    ),
    413: payloadTooLargeResponse,
    422: authError("An account already uses this address (code USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL)."),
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
        "that is not allowed (code forbidden).",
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
    403: foreignOriginResponse,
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

/** Routes of better-auth that the clients call, the only ones the OpenAPI document describes. */
const DESCRIBED_AUTH_ROUTES = [signUpRoute, signInRoute, signOutRoute, requestPasswordResetRoute, resetPasswordRoute];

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

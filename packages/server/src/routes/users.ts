import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { AccountEnv } from "../middlewares/session";
import { errorBodySchema } from "../models/error";
import { userSchema, userUpdateSchema } from "../models/users";
import { getProfile, updateProfile } from "../services/users";
import type { AccountWriter } from "../services/users";
import { createRouter } from "../utils/router";

const PROFILE_PATH = "/users/me";

const errorContent = { "application/json": { schema: errorBodySchema } };

const profileContent = { "application/json": { schema: userSchema } };

const unauthenticatedResponse = {
  description: "No valid session or token (code unauthenticated).",
  content: errorContent,
};

const getProfileRoute = createRoute({
  method: "get",
  path: PROFILE_PATH,
  summary: "Current user and preferences",
  responses: {
    200: {
      description: "The profile of the signed-in account.",
      content: profileContent,
    },
    401: unauthenticatedResponse,
  },
});

const updateProfileRoute = createRoute({
  method: "patch",
  path: PROFILE_PATH,
  summary: "Update my display name or language (outside any group log)",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: userUpdateSchema } },
    },
  },
  responses: {
    200: {
      description: "The profile after the change.",
      content: profileContent,
    },
    400: {
      description: "The display name or the language is invalid (code invalid_request).",
      content: errorContent,
    },
    401: unauthenticatedResponse,
    403: {
      description: "The request comes from an origin that is not allowed (code forbidden).",
      content: errorContent,
    },
  },
});

/** What the profile routes need from the server. */
export type UsersRouterDependencies = {
  readonly db: Kysely<Database>;
  readonly writeAccount: AccountWriter;
};

/**
 * Creates the routes of the profile of the signed-in account, which need an account.
 *
 * @param dependencies - Database and account writes.
 * @returns The router, to mount on the versioned API behind the session check.
 */
export function createUsersRouter(dependencies: UsersRouterDependencies): OpenAPIHono<AccountEnv> {
  const { db, writeAccount } = dependencies;

  return createRouter<AccountEnv>()
    .openapi(getProfileRoute, async function handleGetProfile(c) {
      return c.json(await getProfile(db, c.var.account.userId), 200);
    })
    .openapi(updateProfileRoute, async function handleUpdateProfile(c) {
      return c.json(await updateProfile(db, writeAccount, c.var.account.userId, c.req.valid("json")), 200);
    });
}

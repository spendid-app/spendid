import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { AccountEnv } from "../middlewares/session";
import { userSchema, userUpdateSchema } from "../models/users";
import { getProfile, requestAccountDeletion, updateProfile } from "../services/accounts/users";
import type { AccountWriter } from "../services/accounts/users";
import { createRouter } from "../utils/router";
import { errorResponse } from "./responses";
import { defineRoute } from "./route-policy";
import type { Clock } from "../utils/time";
import type { UserStreams } from "../services/events/user-streams";

const PROFILE_PATH = "/users/me";

const profileContent = { "application/json": { schema: userSchema } };

const getProfileRoute = defineRoute(
  { access: "account" },
  {
    method: "get",
    operationId: "getProfile",
    path: PROFILE_PATH,
    summary: "Get my profile",
    description: "Current user and preferences.",
    tags: [API_TAGS.account.name],
    responses: {
      200: { description: "The profile of the signed-in account.", content: profileContent },
    },
  },
);

const updateProfileRoute = defineRoute(
  { access: "account" },
  {
    method: "patch",
    operationId: "updateProfile",
    path: PROFILE_PATH,
    summary: "Update my profile",
    description: "Update my display name or language (outside any group log).",
    tags: [API_TAGS.account.name],
    request: {
      body: { required: true, content: { "application/json": { schema: userUpdateSchema } } },
    },
    responses: {
      200: { description: "The profile after the change.", content: profileContent },
      400: errorResponse("The display name or the language is invalid (code invalid_request)."),
    },
  },
);

const deleteAccountRoute = defineRoute(
  { access: "account" },
  {
    method: "delete",
    operationId: "deleteAccount",
    path: PROFILE_PATH,
    summary: "Delete my account",
    description:
      "Request the deletion of the account after the retention delay. Every session of the account is " +
      "revoked; only a new sign-in before the end of the delay cancels the request.",
    tags: [API_TAGS.account.name],
    responses: {
      204: { description: "The deletion is requested and every session of the account is revoked." },
    },
  },
);

/** What the profile routes need from the server. */
export type UsersRouterDependencies = {
  readonly db: Kysely<Database>;
  readonly writeAccount: AccountWriter;
  /** Clock of the deletion requests. */
  readonly now: Clock;
  /** Open event streams, which a deletion request ends with the sessions of its account. */
  readonly userStreams: UserStreams;
};

/** Creates the routes of the profile of the signed-in account, which need an account. */
export function createUsersRouter(dependencies: UsersRouterDependencies): OpenAPIHono<AccountEnv> {
  const { db, writeAccount, now, userStreams } = dependencies;

  return createRouter<AccountEnv>()
    .openapi(getProfileRoute, async function handleGetProfile(c) {
      return c.json(await getProfile(db, c.var.account.userId), 200);
    })
    .openapi(updateProfileRoute, async function handleUpdateProfile(c) {
      return c.json(await updateProfile(db, writeAccount, c.var.account.userId, c.req.valid("json")), 200);
    })
    .openapi(deleteAccountRoute, async function handleDeleteAccount(c) {
      await requestAccountDeletion(db, userStreams, c.var.account.userId, now());

      return c.body(null, 204);
    });
}

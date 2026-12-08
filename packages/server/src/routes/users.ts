import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { AccountEnv } from "../middlewares/session";
import { accountExportSchema } from "../models/account-export";
import { errorBodySchema } from "../models/error";
import { userSchema, userUpdateSchema } from "../models/users";
import { readAccountExport } from "../services/account-export";
import { getProfile, requestAccountDeletion, updateProfile } from "../services/users";
import type { AccountWriter } from "../services/users";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { Clock } from "../utils/time";
import type { UserStreams } from "../utils/user-streams";
import {
  foreignOriginResponse,
  payloadTooLargeResponse,
  rateLimitedResponse,
  unauthenticatedResponse,
} from "./responses";

const PROFILE_PATH = "/users/me";

/** Path of the export of the signed-in account, also in the syntax of Hono for its rate limit. */
export const ACCOUNT_EXPORT_PATH = `${PROFILE_PATH}/export`;

/** Name of the file of the export of an account, so that a browser saves it instead of showing it. */
const ACCOUNT_EXPORT_DISPOSITION = 'attachment; filename="spendid-account.json"';

const errorContent = { "application/json": { schema: errorBodySchema } };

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
      200: {
        description: "The profile of the signed-in account.",
        content: profileContent,
      },
      401: unauthenticatedResponse,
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
      413: payloadTooLargeResponse,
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
      401: unauthenticatedResponse,
      403: foreignOriginResponse,
    },
  },
);

const exportAccountRoute = defineRoute(
  {
    access: "account",
    rate: "export",
  },
  {
    method: "get",
    operationId: "exportAccount",
    path: ACCOUNT_EXPORT_PATH,
    summary: "Export my account data",
    description: "Export of the account's data (profile, groups, expenses) as JSON.",
    tags: [API_TAGS.account.name],
    responses: {
      200: {
        description:
          "The profile, then each group the account is a member of, deleted groups left out, as a JSON group export " +
          "with the role and the participant of the account. Never a payment method, a session, a device, an " +
          "invitation link or a photo.",
        content: { "application/json": { schema: accountExportSchema } },
      },
      401: unauthenticatedResponse,
      429: rateLimitedResponse,
    },
  },
);

/** What the profile routes need from the server. */
export type UsersRouterDependencies = {
  readonly db: Kysely<Database>;
  readonly writeAccount: AccountWriter;
  /** Clock of the deletion requests and of the exports. */
  readonly now: Clock;
  /** Open event streams, which a deletion request ends with the sessions of its account. */
  readonly userStreams: UserStreams;
};

/**
 * Creates the routes of the profile of the signed-in account, which need an account.
 *
 * @param dependencies - Database, account writes, clock and open event streams.
 * @returns The router, to mount on the versioned API behind the session check.
 */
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
    })
    .openapi(exportAccountRoute, async function handleExportAccount(c) {
      return c.json(await readAccountExport(db, c.var.account.userId, now()), 200, {
        "content-disposition": ACCOUNT_EXPORT_DISPOSITION,
      });
    });
}

import { z } from "@hono/zod-openapi";
import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { AVATAR_MAX_BYTES } from "@spendid/shared";
import { etag } from "hono/etag";
import { STORED_IMAGE_TYPE } from "../images/reencode";
import { RETAINED_304_HEADERS_WITH_CORS } from "../middlewares/cors";
import type { AccountEnv } from "../middlewares/session";
import { imageUploadSchema } from "../models/media";
import { avatarParamsSchema, userSchema } from "../models/users";
import { readAvatarFile, removeAvatar, replaceAvatar } from "../services/avatars";
import type { AvatarDependencies } from "../services/avatars";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import { errorResponse, foreignOriginResponse, rateLimitedResponse, unauthenticatedResponse } from "./responses";

/** Path of the profile photo of the signed-in account, also in the syntax of Hono for its body and rate limits. */
export const AVATAR_PATH = "/users/me/avatar";

/**
 * Caching of a profile photo, by the client only and never by a shared cache.
 *
 * Its address stays the same when the photo changes, so the client asks again each time and gets 304 while the photo
 * matches its entity tag.
 */
const AVATAR_CACHE_CONTROL = "private, no-cache";

const downloadAvatarRoute = defineRoute(
  { access: "account" },
  {
    method: "get",
    operationId: "downloadAvatar",
    path: "/users/{userId}/avatar",
    summary: "Download a profile photo",
    description:
      "Download the profile photo of an account: my own, or that of a member of a group I belong to " +
      "(authenticated route, never a public URL).",
    tags: [API_TAGS.account.name],
    middleware: [etag({ retainedHeaders: RETAINED_304_HEADERS_WITH_CORS })],
    request: { params: avatarParamsSchema },
    responses: {
      200: {
        description: "The re-encoded image, served as an attachment that a browser never sniffs, with its entity tag.",
        content: { [STORED_IMAGE_TYPE]: { schema: z.string().openapi({ format: "binary" }) } },
      },
      304: { description: "The photo matches the entity tag of If-None-Match." },
      400: errorResponse("The identifier of the path is not a UUID (code invalid_request)."),
      401: unauthenticatedResponse,
      404: errorResponse(
        "Unknown account, an account that shares no group with mine (a deleted group or one I left does not count), " +
          "or an account without a profile photo (code not_found).",
      ),
    },
  },
);

const replaceAvatarRoute = defineRoute(
  {
    access: "account",
    bodyLimit: "avatar-upload",
    rate: "upload",
  },
  {
    method: "put",
    operationId: "replaceAvatar",
    path: AVATAR_PATH,
    summary: "Replace my profile photo",
    description:
      "Replace my profile photo (multipart, jpeg, png or webp, at most 5 MiB), re-encoded and downscaled " +
      "by the server, EXIF stripped.",
    tags: [API_TAGS.account.name],
    request: {
      body: {
        required: true,
        content: { "multipart/form-data": { schema: imageUploadSchema } },
      },
    },
    responses: {
      200: {
        description: "The profile after the change.",
        content: { "application/json": { schema: userSchema } },
      },
      400: errorResponse("The file is missing, or is not a jpeg, png or webp image (code invalid_request)."),
      401: unauthenticatedResponse,
      403: foreignOriginResponse,
      413: errorResponse(`Larger than ${AVATAR_MAX_BYTES} bytes (code payload_too_large).`),
      429: rateLimitedResponse,
    },
  },
);

const removeAvatarRoute = defineRoute(
  { access: "account" },
  {
    method: "delete",
    operationId: "removeAvatar",
    path: AVATAR_PATH,
    summary: "Remove my profile photo",
    description: "Remove my profile photo (initials are shown instead).",
    tags: [API_TAGS.account.name],
    responses: {
      204: { description: "The photo and its file are deleted, or the account had none." },
      401: unauthenticatedResponse,
      403: foreignOriginResponse,
    },
  },
);

/**
 * Creates the routes of the profile photos.
 *
 * Any account in a shared group downloads a photo; only the signed-in account changes its own, outside any group log.
 *
 * @param dependencies - Database, media files and the bound of the images re-encoded at once.
 * @returns The router, to mount on the versioned API behind the session check.
 */
export function createAvatarRouter(dependencies: AvatarDependencies): OpenAPIHono<AccountEnv> {
  return createRouter<AccountEnv>()
    .openapi(downloadAvatarRoute, async function handleDownloadAvatar(c) {
      const { userId } = c.req.valid("param");
      const content = await readAvatarFile(dependencies, c.var.account.userId, userId);

      return c.body(content, 200, {
        "content-type": STORED_IMAGE_TYPE,
        "content-disposition": `attachment; filename="${userId}.webp"`,
        "x-content-type-options": "nosniff",
        "cache-control": AVATAR_CACHE_CONTROL,
      });
    })
    .openapi(replaceAvatarRoute, async function handleReplaceAvatar(c) {
      const { file } = c.req.valid("form");

      return c.json(await replaceAvatar(dependencies, c.var.account.userId, file), 200);
    })
    .openapi(removeAvatarRoute, async function handleRemoveAvatar(c) {
      await removeAvatar(dependencies, c.var.account.userId);

      return c.body(null, 204);
    });
}

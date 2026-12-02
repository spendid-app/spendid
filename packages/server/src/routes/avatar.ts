import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { AVATAR_MAX_BYTES } from "@spendid/shared";
import type { AccountEnv } from "../middlewares/session";
import { limitUpload } from "../middlewares/upload-limit";
import { imageUploadSchema } from "../models/media";
import { userSchema } from "../models/users";
import { removeAvatar, replaceAvatar } from "../services/avatars";
import type { AvatarDependencies } from "../services/avatars";
import { createRouter } from "../utils/router";
import { errorResponse, foreignOriginResponse, unauthenticatedResponse } from "./responses";

const AVATAR_PATH = "/users/me/avatar";

const replaceAvatarRoute = createRoute({
  method: "put",
  path: AVATAR_PATH,
  summary:
    "Replace my profile photo (multipart, jpeg, png or webp, at most 5 MiB), re-encoded and downscaled by the " +
    "server, EXIF stripped",
  middleware: [limitUpload(AVATAR_MAX_BYTES)],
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
  },
});

const removeAvatarRoute = createRoute({
  method: "delete",
  path: AVATAR_PATH,
  summary: "Remove my profile photo (initials are shown instead)",
  responses: {
    204: { description: "The photo and its file are deleted, or the account had none." },
    401: unauthenticatedResponse,
    403: foreignOriginResponse,
  },
});

/**
 * Creates the routes of the profile photo of the signed-in account, outside any group log.
 *
 * @param dependencies - Database and media files.
 * @returns The router, to mount on the versioned API behind the session check.
 */
export function createAvatarRouter(dependencies: AvatarDependencies): OpenAPIHono<AccountEnv> {
  return createRouter<AccountEnv>()
    .openapi(replaceAvatarRoute, async function handleReplaceAvatar(c) {
      const { file } = c.req.valid("form");

      return c.json(await replaceAvatar(dependencies, c.var.account.userId, file), 200);
    })
    .openapi(removeAvatarRoute, async function handleRemoveAvatar(c) {
      await removeAvatar(dependencies, c.var.account.userId);

      return c.body(null, 204);
    });
}

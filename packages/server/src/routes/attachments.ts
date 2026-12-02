import { createRoute, z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { STORED_IMAGE_TYPE } from "../images/reencode";
import type { GroupEnv } from "../middlewares/membership";
import { limitUpload } from "../middlewares/upload-limit";
import {
  attachmentParamsSchema,
  attachmentQuerySchema,
  expenseAttachmentsParamsSchema,
  imageUploadSchema,
  mediaSchema,
} from "../models/media";
import { uploadAttachment } from "../services/attachment-uploads";
import { deleteAttachment, listAttachments, readAttachmentFile } from "../services/attachments";
import type { AttachmentDependencies } from "../services/attachments";
import { createRouter } from "../utils/router";
import { errorResponse, foreignOriginResponse, groupDeletedResponse, unauthenticatedResponse } from "./responses";

/** Path of the upload, in the syntax of Hono, for the body limit that runs before the multipart body is read. */
const UPLOAD_PATH = "/groups/:groupId/expenses/:expenseId/attachments";

/**
 * Caching of a served photo, by the client only and never by a shared cache.
 *
 * It lasts for good: the file of a photo never changes once stored.
 */
const MEDIA_CACHE_CONTROL = "private, max-age=31536000, immutable";

const expenseNotFoundResponse = errorResponse(
  "Unknown group, the account is not a member of it, or the expense is unknown or deleted (code not_found).",
);

const mediaNotFoundResponse = errorResponse(
  "Unknown group, the account is not a member of it, the expense is unknown or deleted, or it has no such photo " +
    "(code not_found).",
);

const uploadAttachmentRoute = createRoute({
  method: "post",
  path: "/groups/{groupId}/expenses/{expenseId}/attachments",
  summary:
    "Upload a receipt photo (multipart, jpeg, png or webp), stored re-encoded to webp without metadata, with a " +
    "thumbnail. The client sends its photos from a queue separate from the outbox, once the mutation that creates " +
    "the expense is acknowledged; the same bytes sent again for the same expense answer the photo already stored.",
  request: {
    params: expenseAttachmentsParamsSchema,
    body: {
      required: true,
      content: { "multipart/form-data": { schema: imageUploadSchema } },
    },
  },
  responses: {
    201: {
      description: "The stored photo, or the one an earlier upload of the same bytes stored.",
      content: { "application/json": { schema: mediaSchema } },
    },
    400: errorResponse("The file is missing, or is not a jpeg, png or webp image (code invalid_request)."),
    401: unauthenticatedResponse,
    403: foreignOriginResponse,
    404: expenseNotFoundResponse,
    409: errorResponse("The expense already has the maximum number of photos (code limit_reached)."),
    410: groupDeletedResponse,
    413: errorResponse("Larger than the photo limit of the instance, LIMIT_PHOTO_MB (code payload_too_large)."),
  },
});

const listAttachmentsRoute = createRoute({
  method: "get",
  path: "/groups/{groupId}/expenses/{expenseId}/attachments",
  summary: "List the photos of an expense",
  request: { params: expenseAttachmentsParamsSchema },
  responses: {
    200: {
      description: "The photos of the expense, oldest first.",
      content: { "application/json": { schema: z.array(mediaSchema) } },
    },
    400: errorResponse("An identifier of the path is not a UUID (code invalid_request)."),
    401: unauthenticatedResponse,
    404: expenseNotFoundResponse,
    410: groupDeletedResponse,
  },
});

const downloadAttachmentRoute = createRoute({
  method: "get",
  path: "/groups/{groupId}/expenses/{expenseId}/attachments/{mediaId}",
  summary: "Download a photo or its thumbnail (authenticated route, never a public URL)",
  request: {
    params: attachmentParamsSchema,
    query: attachmentQuerySchema,
  },
  responses: {
    200: {
      description: "The re-encoded image, served as an attachment that a browser never sniffs.",
      content: { [STORED_IMAGE_TYPE]: { schema: z.string().openapi({ format: "binary" }) } },
    },
    400: errorResponse("An identifier of the path or the variant is invalid (code invalid_request)."),
    401: unauthenticatedResponse,
    404: mediaNotFoundResponse,
    410: groupDeletedResponse,
  },
});

const deleteAttachmentRoute = createRoute({
  method: "delete",
  path: "/groups/{groupId}/expenses/{expenseId}/attachments/{mediaId}",
  summary: "Delete a photo",
  request: { params: attachmentParamsSchema },
  responses: {
    204: { description: "The photo and its files are deleted." },
    400: errorResponse("An identifier of the path is not a UUID (code invalid_request)."),
    401: unauthenticatedResponse,
    403: foreignOriginResponse,
    404: mediaNotFoundResponse,
    410: groupDeletedResponse,
  },
});

/**
 * Names the downloaded file after the photo, so that nothing of the upload, not even its name, is served back.
 *
 * @param mediaId - Photo downloaded.
 * @param variant - The image, or its thumbnail.
 */
function contentDisposition(mediaId: string, variant: string): string {
  const suffix = variant === "thumbnail" ? "-thumbnail" : "";

  return `attachment; filename="${mediaId}${suffix}.webp"`;
}

/**
 * Creates the routes of the receipt photos of an expense.
 *
 * @param dependencies - Database, clock, limits, media files and listener of the group log.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createAttachmentsRouter(dependencies: AttachmentDependencies): OpenAPIHono<GroupEnv> {
  const router = createRouter<GroupEnv>();

  router.on("POST", UPLOAD_PATH, limitUpload(dependencies.limits.photoBytes));

  return router
    .openapi(uploadAttachmentRoute, async function handleUploadAttachment(c) {
      const { expenseId } = c.req.valid("param");
      const { file } = c.req.valid("form");

      return c.json(await uploadAttachment(dependencies, c.var.membership, expenseId, file), 201);
    })
    .openapi(listAttachmentsRoute, async function handleListAttachments(c) {
      const { expenseId } = c.req.valid("param");

      return c.json(await listAttachments(dependencies.db, c.var.membership.group.id, expenseId), 200);
    })
    .openapi(downloadAttachmentRoute, async function handleDownloadAttachment(c) {
      const { expenseId, mediaId } = c.req.valid("param");
      const { variant } = c.req.valid("query");
      const media = await readAttachmentFile(dependencies, c.var.membership.group.id, expenseId, mediaId, variant);

      return c.body(media.content, 200, {
        "content-type": media.mime,
        "content-disposition": contentDisposition(mediaId, variant),
        "x-content-type-options": "nosniff",
        "cache-control": MEDIA_CACHE_CONTROL,
      });
    })
    .openapi(deleteAttachmentRoute, async function handleDeleteAttachment(c) {
      const { expenseId, mediaId } = c.req.valid("param");

      await deleteAttachment(dependencies, c.var.membership, expenseId, mediaId);

      return c.body(null, 204);
    });
}

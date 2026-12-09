import { z } from "@hono/zod-openapi";
import { IMAGE_MIME_TYPES } from "@spendid/shared";
import { groupParamsSchema } from "./groups";

/** Receipt photo of an expense, as stored and served: always the re-encoded file, never the upload. */
export const mediaSchema = z
  .object({
    id: z.uuid(),
    expenseId: z.uuid(),
    /** Type of the stored file. */
    mime: z.enum(IMAGE_MIME_TYPES),
    /** Bytes of the stored file. */
    size: z.number().int().positive(),
  })
  .openapi("Media");

/** Receipt photo of an expense, as stored and served. */
export type Media = z.infer<typeof mediaSchema>;

/** Expense whose photos a route reads or changes. */
export const expenseAttachmentsParamsSchema = groupParamsSchema.extend({ expenseId: z.uuid() });

/** One photo of an expense. */
export const attachmentParamsSchema = expenseAttachmentsParamsSchema.extend({ mediaId: z.uuid() });

/** File of a photo that a download asks for: the re-encoded image, or its thumbnail. */
const MEDIA_VARIANTS = ["full", "thumbnail"] as const;

/** File of a photo that a download asks for. */
export type MediaVariant = (typeof MEDIA_VARIANTS)[number];

/** Query of a photo download. */
export const attachmentQuerySchema = z.object({
  variant: z.enum(MEDIA_VARIANTS).default("full").openapi({ description: "The re-encoded image, or its thumbnail." }),
});

/** Multipart body of an upload: one image file, jpeg, png or webp, recognized by its content. */
export const imageUploadSchema = z.object({
  file: z.file().openapi({ type: "string", format: "binary" }),
});

/** Stored files of a photo: the re-encoded image and its thumbnail. */
type MediaFileKeys = {
  readonly storageKey: string;
  readonly thumbnailKey: string;
};

/** Photo with the keys of its files, as the services read it. */
export type StoredMedia = Media & MediaFileKeys;

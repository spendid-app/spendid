/**
 * Image formats accepted for a receipt photo and for a profile photo: jpeg, png and webp.
 *
 * See `media.mime` in `docs/dev/plan/schema.sql`, `Media.mime` in `docs/dev/plan/openapi.yaml` and the "Profile photo"
 * rule in `docs/dev/plan/functional.md`.
 */
export const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** MIME type of an accepted image, one of {@link IMAGE_MIME_TYPES}. */
export type ImageMimeType = (typeof IMAGE_MIME_TYPES)[number];

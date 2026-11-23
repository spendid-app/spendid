/** Image formats accepted for a receipt photo and for a profile photo: jpeg, png and webp. */
export const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** MIME type of an accepted image, one of {@link IMAGE_MIME_TYPES}. */
export type ImageMimeType = (typeof IMAGE_MIME_TYPES)[number];

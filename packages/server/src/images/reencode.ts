import type { ImageMimeType } from "@spendid/shared";
import sharp from "sharp";
import type { FormatEnum, Sharp } from "sharp";

/** Media type of every file the server stores and serves: all images are re-encoded to it. */
export const STORED_IMAGE_TYPE = "image/webp" satisfies ImageMimeType;

/**
 * Largest number of pixels an uploaded image may declare, checked before its pixels are decoded.
 *
 * It bounds the memory of decoding a small file that declares a huge image; 60 megapixels is above the full resolution
 * of a 48-megapixel phone camera.
 */
export const MAX_INPUT_PIXELS = 60_000_000;

/** Longest side, in pixels, of a stored receipt photo. */
export const PHOTO_MAX_SIDE_PX = 2048;

/** Longest side, in pixels, of the thumbnail of a receipt photo. */
export const THUMBNAIL_MAX_SIDE_PX = 320;

/** Longest side, in pixels, of a stored profile photo. */
export const AVATAR_MAX_SIDE_PX = 512;

/** Quality of the webp encoder, from 1 to 100. */
const WEBP_QUALITY = 80;

/** Format sharp reads from the content of each accepted type. */
const SHARP_FORMATS: Readonly<Record<ImageMimeType, keyof FormatEnum>> = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};

// Keeps no decoded image in memory between two uploads.
sharp.cache(false);

/** Raised when the content cannot be decoded as an image of the type its signature announced, or is too large. */
export class UndecodableImageError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "UndecodableImageError";
  }
}

/** A re-encoded receipt photo and its thumbnail, both webp without metadata. */
export type EncodedPhoto = {
  readonly image: Uint8Array;
  readonly thumbnail: Uint8Array;
};

function decoder(content: Uint8Array): Sharp {
  return sharp(content, {
    limitInputPixels: MAX_INPUT_PIXELS,
    animated: false,
  });
}

/**
 * Checks that sharp reads the content as the format of its signature, before any pixel is decoded.
 *
 * sharp recognizes many more formats than the three the server accepts (SVG, TIFF, HEIF…): this keeps its other
 * decoders out of reach of an upload.
 */
async function assertFormat(content: Uint8Array, mime: ImageMimeType): Promise<void> {
  let format: string | undefined;

  try {
    ({ format } = await decoder(content).metadata());
  } catch (error) {
    throw new UndecodableImageError("The content is not a readable image.", { cause: error });
  }

  if (format !== SHARP_FORMATS[mime]) {
    throw new UndecodableImageError(`The content is not a ${SHARP_FORMATS[mime]} image.`);
  }
}

/**
 * Decodes, turns upright, downscales to fit a square and encodes to webp.
 *
 * sharp writes no metadata unless asked to: the EXIF block (GPS position, device, date), the XMP and IPTC blocks and
 * the ICC profile are all dropped, after the orientation of the EXIF block has been applied to the pixels.
 */
async function encodeWithin(content: Uint8Array, maxSide: number): Promise<Uint8Array> {
  try {
    return await decoder(content)
      .rotate()
      .resize({
        width: maxSide,
        height: maxSide,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer();
  } catch (error) {
    throw new UndecodableImageError("The image cannot be decoded.", { cause: error });
  }
}

/**
 * Re-encodes an uploaded receipt photo: the stored image and its thumbnail, never the original.
 *
 * @param content - Bytes of the upload, whose signature is `mime`.
 * @param mime - Type its signature revealed.
 * @returns The webp image, at most {@link PHOTO_MAX_SIDE_PX} on its longest side, and its thumbnail.
 * @throws {UndecodableImageError} The content is not an image of that type, or declares more than
 *   {@link MAX_INPUT_PIXELS} pixels.
 */
export async function encodePhoto(content: Uint8Array, mime: ImageMimeType): Promise<EncodedPhoto> {
  await assertFormat(content, mime);

  return {
    image: await encodeWithin(content, PHOTO_MAX_SIDE_PX),
    thumbnail: await encodeWithin(content, THUMBNAIL_MAX_SIDE_PX),
  };
}

/**
 * Re-encodes an uploaded profile photo, downscaled to {@link AVATAR_MAX_SIDE_PX}.
 *
 * @param content - Bytes of the upload, whose signature is `mime`.
 * @param mime - Type its signature revealed.
 * @returns The webp image, without metadata.
 * @throws {UndecodableImageError} The content is not an image of that type, or declares too many pixels.
 */
export async function encodeAvatar(content: Uint8Array, mime: ImageMimeType): Promise<Uint8Array> {
  await assertFormat(content, mime);

  return await encodeWithin(content, AVATAR_MAX_SIDE_PX);
}

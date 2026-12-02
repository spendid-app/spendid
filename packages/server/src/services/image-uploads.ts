import type { ImageMimeType } from "@spendid/shared";
import { UndecodableImageError } from "../images/reencode";
import { detectImageType } from "../images/signature";
import { ApiError } from "../utils/errors";

/** Uploaded file whose size and signature are checked, not yet decoded. */
export type ImageUpload = {
  readonly content: Uint8Array;
  /** Type its signature revealed. */
  readonly mime: ImageMimeType;
};

/**
 * Checks the size and the signature of an uploaded file, before any byte of it is decoded.
 *
 * @param file - File of the multipart body.
 * @param maxBytes - Largest size accepted.
 * @returns Its bytes and the type of its signature.
 * @throws {ApiError} `payload_too_large` above `maxBytes`, `invalid_request` for a file that is not a jpeg, png or
 *   webp image.
 */
export async function readImageUpload(file: File, maxBytes: number): Promise<ImageUpload> {
  if (file.size > maxBytes) {
    throw new ApiError("payload_too_large", `The file is larger than ${maxBytes} bytes.`);
  }

  const content = await file.bytes();
  const mime = detectImageType(content);

  if (mime === undefined) {
    throw new ApiError("invalid_request", "The file is not a jpeg, png or webp image.");
  }

  return {
    content,
    mime,
  };
}

/**
 * Re-encodes an upload, and answers an image that cannot be decoded as an invalid request.
 *
 * @param encode - Re-encoding of the upload.
 * @returns What the re-encoding returns.
 * @throws {ApiError} `invalid_request` when the image cannot be decoded or declares too many pixels.
 */
export async function reencodeUpload<Encoded>(encode: () => Promise<Encoded>): Promise<Encoded> {
  try {
    return await encode();
  } catch (error) {
    if (error instanceof UndecodableImageError) {
      throw new ApiError("invalid_request", "The image cannot be decoded, or has too many pixels.");
    }

    throw error;
  }
}

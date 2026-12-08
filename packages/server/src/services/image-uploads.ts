import type { ImageMimeType } from "@spendid/shared";
import { UndecodableImageError } from "../images/reencode";
import { detectImageType } from "../images/signature";
import type { ConcurrencyLimit } from "../utils/concurrency-limit";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";

const log = createLogger("media");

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
    log.debug("An upload is refused: its file is larger than the limit.", {
      bytes: file.size,
      maxBytes,
    });
    throw new ApiError("payload_too_large", `The file is larger than ${maxBytes} bytes.`);
  }

  const content = await file.bytes();
  const mime = detectImageType(content);

  if (mime === undefined) {
    log.debug("An upload is refused: its signature is not one of an accepted image.", { bytes: file.size });
    throw new ApiError("invalid_request", "The file is not a jpeg, png or webp image.");
  }

  log.debug("An upload is read.", {
    bytes: file.size,
    mime,
  });

  return {
    content,
    mime,
  };
}

/**
 * Re-encodes an upload once the bound of the images re-encoded at once lets it.
 *
 * Uploads wait for their turn in the order they came; an image that cannot be decoded is answered as an invalid
 * request.
 *
 * @param encodes - Bound of the images re-encoded at once, shared by every upload of the server.
 * @param encode - Re-encoding of the upload.
 * @returns What the re-encoding returns.
 * @throws {ApiError} `invalid_request` when the image cannot be decoded or declares too many pixels.
 */
export async function reencodeUpload<Encoded>(
  encodes: ConcurrencyLimit,
  encode: () => Promise<Encoded>,
): Promise<Encoded> {
  const queuedAt = performance.now();

  return await encodes.run(async () => await encodeNow(encode, Math.round(performance.now() - queuedAt)));
}

async function encodeNow<Encoded>(encode: () => Promise<Encoded>, waitedMs: number): Promise<Encoded> {
  const startedAt = performance.now();

  try {
    const encoded = await encode();

    log.debug("An upload is re-encoded.", {
      waitedMs,
      durationMs: Math.round(performance.now() - startedAt),
    });

    return encoded;
  } catch (error) {
    if (error instanceof UndecodableImageError) {
      log.debug("An upload is refused: the image cannot be decoded.", {
        durationMs: Math.round(performance.now() - startedAt),
      });
      throw new ApiError("invalid_request", "The image cannot be decoded, or has too many pixels.");
    }

    throw error;
  }
}

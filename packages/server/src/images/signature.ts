import type { ImageMimeType } from "@spendid/shared";

/** Bytes at a fixed offset of a file that identify its format. */
type SignaturePart = {
  readonly offset: number;
  readonly bytes: readonly number[];
};

type ImageSignature = {
  readonly mime: ImageMimeType;
  /** Every part must match; a format may leave bytes between them free, as the length of a RIFF chunk. */
  readonly parts: readonly SignaturePart[];
};

const ASCII_RIFF = [0x52, 0x49, 0x46, 0x46];

const ASCII_WEBP = [0x57, 0x45, 0x42, 0x50];

/** Offset of the form type of a RIFF file, after the `RIFF` tag and the 4 bytes of its length. */
const RIFF_FORM_TYPE_OFFSET = 8;

const IMAGE_SIGNATURES: readonly ImageSignature[] = [
  {
    mime: "image/jpeg",
    parts: [
      {
        offset: 0,
        bytes: [0xff, 0xd8, 0xff],
      },
    ],
  },
  {
    mime: "image/png",
    parts: [
      {
        offset: 0,
        bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      },
    ],
  },
  {
    mime: "image/webp",
    parts: [
      {
        offset: 0,
        bytes: ASCII_RIFF,
      },
      {
        offset: RIFF_FORM_TYPE_OFFSET,
        bytes: ASCII_WEBP,
      },
    ],
  },
];

function partMatches(content: Uint8Array, part: SignaturePart): boolean {
  return part.bytes.every((byte, index) => content[part.offset + index] === byte);
}

/**
 * Recognizes a jpeg, png or webp image by the first bytes of its content, never by its name or declared type.
 *
 * @param content - Bytes of the file as uploaded.
 * @returns The media type its signature reveals, or `undefined` for any other content.
 */
export function detectImageType(content: Uint8Array): ImageMimeType | undefined {
  return IMAGE_SIGNATURES.find((signature) => signature.parts.every((part) => partMatches(content, part)))?.mime;
}

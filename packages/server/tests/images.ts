import { deflateSync } from "node:zlib";
import type { OpenAPIHono } from "@hono/zod-openapi";
import sharp from "sharp";
import type { Sharp } from "sharp";
import { WEB_ORIGIN, bearer } from "./accounts";

/** Maker written in the EXIF block of the test photos, searched for in the stored files. */
const EXIF_MAKER = "SpendidTestPhone";

/** Latitude written in the GPS block of the test photos. */
const GPS_LATITUDE = "48/1 51/1 2400/100";

/** Size of a test photo. */
type ImageSize = {
  readonly width: number;
  readonly height: number;
};

const DEFAULT_SIZE: ImageSize = {
  width: 64,
  height: 48,
};

/** Accepted formats of a test photo, as sharp names them. */
export type TestImageFormat = "jpeg" | "png" | "webp";

function canvas(size: ImageSize, red: number): Sharp {
  return sharp({
    create: {
      width: size.width,
      height: size.height,
      channels: 3,
      background: {
        r: red,
        g: 80,
        b: 160,
      },
    },
  });
}

/**
 * Creates a photo that carries a GPS position and a device maker in its EXIF block, as a phone writes them.
 *
 * @param format - Format of the file.
 * @param red - Red level of its pixels, so that two photos with different values have different bytes.
 * @param size - Dimensions in pixels.
 * @returns The bytes of the file.
 */
export async function photoWithGps(
  format: TestImageFormat = "jpeg",
  red = 200,
  size: ImageSize = DEFAULT_SIZE,
): Promise<Uint8Array<ArrayBuffer>> {
  const image = await canvas(size, red)
    .withExif({
      IFD0: { Make: EXIF_MAKER },
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: GPS_LATITUDE,
      },
    })
    .toFormat(format)
    .toBuffer();

  return new Uint8Array(image);
}

/**
 * Creates a jpeg photo whose file is at least the given size, its pixels made of noise that compresses badly.
 *
 * @param minBytes - Smallest size of the file.
 * @returns The bytes of the file.
 */
export async function photoOfAtLeast(minBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const side = Math.ceil(Math.sqrt(minBytes));
  const noise = sharp({
    create: {
      width: side,
      height: side,
      channels: 3,
      background: "#000000",
      noise: {
        type: "gaussian",
        mean: 128,
        sigma: 60,
      },
    },
  });
  const image = new Uint8Array(await noise.jpeg({ quality: 100 }).toBuffer());

  if (image.byteLength < minBytes) {
    throw new Error(`The noise photo has ${image.byteLength} bytes, fewer than ${minBytes}.`);
  }

  return image;
}

/**
 * Tells whether a file still holds the EXIF of the test photos, in a block or anywhere in its bytes.
 *
 * @param content - Bytes of the file.
 */
export async function holdsTestExif(content: Uint8Array): Promise<boolean> {
  const { exif, xmp, icc } = await sharp(content).metadata();

  return exif !== undefined || xmp !== undefined || icc !== undefined || Buffer.from(content).includes(EXIF_MAKER);
}

/**
 * Reads the format and the dimensions of an image.
 *
 * @param content - Bytes of the file.
 */
export async function imageInfo(content: Uint8Array): Promise<{ format: string | undefined } & Partial<ImageSize>> {
  const { format, width, height } = await sharp(content).metadata();

  return {
    format,
    width,
    height,
  };
}

/**
 * Builds the multipart body of an upload.
 *
 * @param content - Bytes of the file.
 * @param name - Name of the file, which the server ignores.
 * @param type - Type the client declares, which the server ignores too.
 */
export function uploadForm(content: Uint8Array<ArrayBuffer>, name = "receipt.jpg", type = "image/jpeg"): FormData {
  const form = new FormData();

  form.append("file", new File([content], name, { type }));

  return form;
}

/**
 * Sends a multipart body from the web client of the instance, signed in as an account.
 *
 * @param app - Application to call.
 * @param method - `POST` or `PUT`.
 * @param path - Path of the route.
 * @param token - Token of the session; no session when undefined.
 * @param form - Multipart body.
 * @returns The response.
 */
export async function sendForm(
  app: OpenAPIHono,
  method: string,
  path: string,
  token: string | undefined,
  form: FormData,
): Promise<Response> {
  return await app.request(path, {
    method,
    headers: {
      origin: WEB_ORIGIN,
      ...(token === undefined ? {} : bearer(token)),
    },
    body: form,
  });
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Bytes of the length that starts a png chunk, before its type. */
const PNG_LENGTH_BYTES = 4;

/** Bytes of the length and of the type of a png chunk, before its data. */
const PNG_CHUNK_HEAD_BYTES = 8;

/** Bytes of the CRC that ends a png chunk. */
const PNG_CRC_BYTES = 4;

/** Bytes of the data of an IHDR chunk: width, height, bit depth, color type, compression, filter, interlace. */
const PNG_IHDR_BYTES = 13;

const PNG_BIT_DEPTH = 8;

const PNG_COLOR_TYPE_RGB = 2;

function pngChunk(type: string, data: Uint8Array = new Uint8Array()): Uint8Array {
  const chunk = new Uint8Array(PNG_CHUNK_HEAD_BYTES + data.length + PNG_CRC_BYTES);
  const view = new DataView(chunk.buffer);
  const crcOffset = PNG_CHUNK_HEAD_BYTES + data.length;

  view.setUint32(0, data.length);
  chunk.set(new TextEncoder().encode(type), PNG_LENGTH_BYTES);
  chunk.set(data, PNG_CHUNK_HEAD_BYTES);
  view.setUint32(crcOffset, Bun.hash.crc32(chunk.subarray(PNG_LENGTH_BYTES, crcOffset)));

  return chunk;
}

/**
 * Builds a png file whose header declares a huge image, with almost no pixel data: a decompression bomb in miniature.
 *
 * @param side - Width and height the header declares.
 * @returns The bytes of the file.
 */
export function pngDeclaring(side: number): Uint8Array<ArrayBuffer> {
  const header = new DataView(new ArrayBuffer(PNG_IHDR_BYTES));

  header.setUint32(0, side);
  header.setUint32(4, side);
  header.setUint8(8, PNG_BIT_DEPTH);
  header.setUint8(9, PNG_COLOR_TYPE_RGB);

  return new Uint8Array([
    ...PNG_SIGNATURE,
    ...pngChunk("IHDR", new Uint8Array(header.buffer)),
    ...pngChunk("IDAT", deflateSync(new Uint8Array(1))),
    ...pngChunk("IEND"),
  ]);
}

import { describe, expect, test } from "bun:test";
import type { ImageMimeType } from "@spendid/shared";
import {
  AVATAR_MAX_SIDE_PX,
  encodeAvatar,
  encodePhoto,
  MAX_INPUT_PIXELS,
  PHOTO_MAX_SIDE_PX,
  THUMBNAIL_MAX_SIDE_PX,
  UndecodableImageError,
} from "../src/images/reencode";
import { detectImageType } from "../src/images/signature";
import { rejectionOf } from "./rejection";
import { holdsTestExif, imageInfo, photoWithGps, pngDeclaring } from "./images";
import type { TestImageFormat } from "./images";

const FORMATS: readonly [TestImageFormat, ImageMimeType][] = [
  ["jpeg", "image/jpeg"],
  ["png", "image/png"],
  ["webp", "image/webp"],
];

describe("signature of an image", () => {
  test.each(FORMATS)("recognizes a %s file by its first bytes", async (format, mime) => {
    expect(detectImageType(await photoWithGps(format))).toBe(mime);
  });

  test("recognizes no other content, however short", () => {
    const encoder = new TextEncoder();

    expect(detectImageType(encoder.encode("GIF89a"))).toBeUndefined();
    expect(detectImageType(encoder.encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeUndefined();
    expect(detectImageType(encoder.encode("RIFF\u0000\u0000\u0000\u0000WAVE"))).toBeUndefined();
    expect(detectImageType(new Uint8Array([0xff, 0xd8]))).toBeUndefined();
    expect(detectImageType(new Uint8Array())).toBeUndefined();
  });
});

describe("re-encoding of an image", () => {
  test.each(FORMATS)("turns a %s photo into a webp image and thumbnail without EXIF", async (format, mime) => {
    const original = await photoWithGps(format);

    expect(await holdsTestExif(original)).toBe(true);

    const { image, thumbnail } = await encodePhoto(original, detectImageType(original) ?? mime);

    expect(await imageInfo(image)).toEqual({
      format: "webp",
      width: 64,
      height: 48,
    });
    expect(await holdsTestExif(image)).toBe(false);
    expect(await holdsTestExif(thumbnail)).toBe(false);
  });

  test("downscales the image and its thumbnail to their longest side, keeping the proportions", async () => {
    const original = await photoWithGps("png", 10, {
      width: PHOTO_MAX_SIDE_PX * 2,
      height: PHOTO_MAX_SIDE_PX,
    });
    const { image, thumbnail } = await encodePhoto(original, "image/png");

    expect(await imageInfo(image)).toEqual({
      format: "webp",
      width: PHOTO_MAX_SIDE_PX,
      height: PHOTO_MAX_SIDE_PX / 2,
    });
    expect(await imageInfo(thumbnail)).toEqual({
      format: "webp",
      width: THUMBNAIL_MAX_SIDE_PX,
      height: THUMBNAIL_MAX_SIDE_PX / 2,
    });
  });

  test("downscales a profile photo to its own longest side", async () => {
    const original = await photoWithGps("jpeg", 10, {
      width: AVATAR_MAX_SIDE_PX,
      height: AVATAR_MAX_SIDE_PX * 2,
    });
    const avatar = await encodeAvatar(original, "image/jpeg");

    expect(await imageInfo(avatar)).toEqual({
      format: "webp",
      width: AVATAR_MAX_SIDE_PX / 2,
      height: AVATAR_MAX_SIDE_PX,
    });
    expect(await holdsTestExif(avatar)).toBe(false);
  });

  test("refuses an image that declares more pixels than the limit, before decoding them", async () => {
    const side = Math.ceil(Math.sqrt(MAX_INPUT_PIXELS)) + 1;
    const error = await rejectionOf(encodePhoto(pngDeclaring(side), "image/png"));

    expect(error).toBeInstanceOf(UndecodableImageError);
    expect(error instanceof Error ? String(error.cause) : "").toContain("pixel limit");
  });

  test("refuses content that another decoder of sharp would read, whatever the type announced", async () => {
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg' width='4' height='4'/>");

    expect(await rejectionOf(encodePhoto(svg, "image/png"))).toBeInstanceOf(UndecodableImageError);
    expect(await rejectionOf(encodeAvatar(await photoWithGps("png"), "image/jpeg"))).toBeInstanceOf(
      UndecodableImageError,
    );
  });

  test("refuses a file whose signature is right but whose content is not an image", async () => {
    const truncated = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

    expect(await rejectionOf(encodePhoto(truncated, "image/jpeg"))).toBeInstanceOf(UndecodableImageError);
  });
});

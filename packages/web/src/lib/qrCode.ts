import { create } from "qrcode";
import { QR_CODE_IMAGE } from "../config/groups";

/** A QR code drawn as one SVG path of unit squares, on a square grid of `size` modules. */
export interface QrCodeDrawing {
  /** Modules on each side, the quiet zone excluded. */
  readonly size: number;
  /** One `M x y h1 v1 h-1 z` square for each dark module. */
  readonly path: string;
}

/**
 * Draws the QR code of a text as an SVG path, which takes the color of the text around it.
 *
 * The code is drawn without an `<svg>` string or a style, so it can be rendered by a template under a content security
 * policy that forbids inline styles.
 *
 * @param text - The text to encode, such as a link.
 * @returns The modules of the code.
 */
export function qrCodeDrawing(text: string): QrCodeDrawing {
  const { modules } = create(text, { errorCorrectionLevel: "M" });
  const squares: string[] = [];

  for (let row = 0; row < modules.size; row++) {
    for (let column = 0; column < modules.size; column++) {
      if (modules.get(row, column) !== 0) {
        squares.push(`M${column} ${row}h1v1h-1z`);
      }
    }
  }

  return { size: modules.size, path: squares.join("") };
}

/** Margin of light modules around a QR code, which readers need to find it. */
export const QR_QUIET_ZONE = 4;

/** Side of a module in the image of a QR code, in pixels. */
const MODULE_PIXELS = 16;

/** Draws a QR code and its margin as a PNG image. */
export function qrCodeImage({ size, path }: QrCodeDrawing): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = (size + 2 * QR_QUIET_ZONE) * MODULE_PIXELS;
  canvas.height = canvas.width;
  const context = canvas.getContext("2d");

  if (context === null) {
    return Promise.reject(new Error("The browser cannot draw the QR code."));
  }

  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.scale(MODULE_PIXELS, MODULE_PIXELS);
  context.translate(QR_QUIET_ZONE, QR_QUIET_ZONE);
  context.fillStyle = "black";
  const modules = new Path2D(path);
  // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type -- A canvas fills a path, not an array.
  context.fill(modules);

  return new Promise((resolve, reject) => {
    canvas.toBlob((image) => {
      if (image === null) {
        reject(new Error("The browser cannot encode the QR code."));

        return;
      }

      resolve(image);
    }, QR_CODE_IMAGE.type);
  });
}

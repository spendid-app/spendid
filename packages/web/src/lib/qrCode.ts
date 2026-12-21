import { create } from "qrcode";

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

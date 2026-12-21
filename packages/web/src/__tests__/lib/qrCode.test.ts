import { describe, expect, test } from "vitest";
import { qrCodeDrawing } from "../../lib/qrCode";

/** The dark modules of a drawing, as `column row` pairs. */
function darkModules(path: string): Set<string> {
  return new Set([...path.matchAll(/M(\d+) (\d+)h1v1h-1z/gu)].map(([, column, row]) => `${column} ${row}`));
}

describe("drawing of a QR code", () => {
  test("draws a square grid of a QR code size, with its three finder patterns", () => {
    const { size, path } = qrCodeDrawing("https://spendid.example/join/0123456789abcdef0123456789abcdef");
    const dark = darkModules(path);

    expect((size - 17) % 4).toBe(0);
    // The outer corner of each finder pattern is dark; the module just inside its border is light.
    for (const [column, row] of [
      [0, 0],
      [size - 1, 0],
      [0, size - 1],
    ]) {
      expect(dark.has(`${column} ${row}`)).toBe(true);
    }
    expect(dark.has("1 1")).toBe(false);
  });

  test("draws a larger code for a longer text", () => {
    expect(qrCodeDrawing("a".repeat(200)).size).toBeGreaterThan(qrCodeDrawing("a").size);
  });
});

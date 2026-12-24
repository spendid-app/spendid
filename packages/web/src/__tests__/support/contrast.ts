/** Color as its red, green and blue channels in sRGB, from 0 to 1. */
export type Rgb = readonly [red: number, green: number, blue: number];

const HEX_COLOR = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i;
const OKLCH_COLOR = /^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)$/;

function encode(linear: number): number {
  const channel = Math.min(1, Math.max(0, linear));

  return channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055;
}

function decode(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

/** Converts a color of CSS Color 4 to sRGB, with the matrices of its specification. */
function fromOklch(lightness: number, chroma: number, hue: number): Rgb {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const long = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const medium = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const short = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;

  return [
    encode(4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short),
    encode(-1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short),
    encode(-0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short),
  ];
}

/**
 * Reads a color written as `#rrggbb` or `oklch(L% C H)`, the forms of the palettes.
 *
 * @throws {TypeError} The color is written in another form.
 */
export function parseColor(color: string): Rgb {
  const hex = HEX_COLOR.exec(color);

  if (hex !== null) {
    const [, red = "", green = "", blue = ""] = hex;

    return [Number.parseInt(red, 16) / 255, Number.parseInt(green, 16) / 255, Number.parseInt(blue, 16) / 255];
  }

  const oklch = OKLCH_COLOR.exec(color);

  if (oklch === null) {
    throw new TypeError(`The color ${color} is neither #rrggbb nor oklch().`);
  }

  const [, lightness, chroma, hue] = oklch;

  return fromOklch(Number(lightness) / 100, Number(chroma), Number(hue));
}

/** Color seen where a translucent one covers another. */
export function blend([red, green, blue]: Rgb, under: Rgb, opacity: number): Rgb {
  const over = (channel: number, below: number): number => channel * opacity + below * (1 - opacity);

  return [over(red, under[0]), over(green, under[1]), over(blue, under[2])];
}

/** Darkens a color as `color-mix(in oklab, <color>, black <share>)` does. */
export function darken([red, green, blue]: Rgb, share: number): Rgb {
  // Black is the origin of Oklab, whose coordinates are cube roots of the light.
  const light = (1 - share) ** 3;

  return [encode(decode(red) * light), encode(decode(green) * light), encode(decode(blue) * light)];
}

function luminance([red, green, blue]: Rgb): number {
  return 0.2126 * decode(red) + 0.7152 * decode(green) + 0.0722 * decode(blue);
}

/** Contrast ratio of two colors, as WCAG 2.2 defines it. */
export function contrast(first: Rgb, second: Rgb): number {
  const lighter = Math.max(luminance(first), luminance(second));
  const darker = Math.min(luminance(first), luminance(second));

  return (lighter + 0.05) / (darker + 0.05);
}

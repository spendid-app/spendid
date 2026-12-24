import { describe, expect, test } from "vitest";
import mainStylesheet from "../../assets/css/main.css?raw";
import { uiColorsStylesheet } from "../../build/uiColors";
import { uiColors, uiTones } from "../../config/theme";
import { contrast, parseColor } from "../support/contrast";
import type { Rgb } from "../support/contrast";

/** Contrast that WCAG 2.2 AA asks of a text (criterion 1.4.3). */
const READABLE = 4.5;

const ACCENTS = ["primary", "secondary", "success", "info", "warning", "error"] as const;
const SECONDARY_TEXTS = ["text-muted", "text-dimmed"] as const;

/** Backgrounds that Nuxt UI gives each theme, and the text it writes on a solid color. */
const THEMES = [
  { theme: "light", page: "#ffffff", elevated: "--ui-color-neutral-100", inverted: "#ffffff" },
  {
    theme: "dark",
    page: "--ui-color-neutral-900",
    elevated: "--ui-color-neutral-800",
    inverted: "--ui-color-neutral-900",
  },
] as const;

const DECLARATION = /(--ui-[\w-]+): (?:var\((--[\w-]+)(?:, ([^;]+))?\)|([^;]+));/g;

/** Reads a color of the stylesheet as a theme resolves it, or a color written as it is. */
function colorReader(theme: "light" | "dark"): (color: string) => Rgb {
  const stylesheet = uiColorsStylesheet(uiColors, uiTones);
  const [common = "", dark = ""] = stylesheet.split(".dark {");
  const values = new Map<string, string>();

  for (const [, name = "", variable = "", fallback, value] of (theme === "dark" ? common + dark : common).matchAll(
    DECLARATION,
  )) {
    values.set(name, value ?? fallback ?? variable);
  }

  const read = (color: string): Rgb => {
    const value = values.get(color) ?? color;

    return value === color ? parseColor(color) : read(value);
  };

  return read;
}

/** Reads the tone of the amounts of a balance: the stylesheet declares that of the light theme, then of the dark one. */
function amountTone(side: "owed" | "owe", theme: "light" | "dark"): Rgb {
  const [light, dark, ...others] = [...mainStylesheet.matchAll(new RegExp(`--color-${side}: ([^;]+);`, "g"))];

  expect(others).toEqual([]);

  return parseColor((theme === "light" ? light : dark)?.[1] ?? "");
}

describe.each(THEMES)("colors of the $theme theme", ({ theme, page, elevated, inverted }) => {
  const read = colorReader(theme);

  test.each(ACCENTS)("a text in the color %s can be read on the page and on a pressed row", (name) => {
    const color = read(`--ui-${name}`);

    expect(contrast(color, read(page))).toBeGreaterThanOrEqual(READABLE);
    expect(contrast(color, read(elevated))).toBeGreaterThanOrEqual(READABLE);
  });

  test.each(ACCENTS)("the text of a solid %s element can be read", (name) => {
    expect(contrast(read(inverted), read(`--ui-${name}`))).toBeGreaterThanOrEqual(READABLE);
  });

  test.each(SECONDARY_TEXTS)("the %s tone can be read on the page and on a pressed row", (name) => {
    const color = read(`--ui-${name}`);

    expect(contrast(color, read(page))).toBeGreaterThanOrEqual(READABLE);
    expect(contrast(color, read(elevated))).toBeGreaterThanOrEqual(READABLE);
  });

  test.each(["owed", "owe"] as const)(
    "an amount in the tone %s can be read on the page and on a pressed row",
    (side) => {
      const color = amountTone(side, theme);

      expect(contrast(color, read(page))).toBeGreaterThanOrEqual(READABLE);
      expect(contrast(color, read(elevated))).toBeGreaterThanOrEqual(READABLE);
    },
  );
});

import { describe, expect, test } from "vitest";
import { uiColorsStylesheet } from "../build/uiColors";
import { uiColors } from "../config/theme";

describe("uiColorsStylesheet", () => {
  const stylesheet = uiColorsStylesheet(uiColors);

  test("gives every semantic color its shades, from its palette with the value as a fallback", () => {
    for (const [name, palette] of Object.entries(uiColors)) {
      expect(stylesheet).toContain(`--ui-color-${name}-50: var(--color-${palette}-50, `);
      expect(stylesheet).toContain(`--ui-color-${name}-950: var(--color-${palette}-950, `);
    }

    expect(stylesheet).toContain("--ui-color-primary-500: var(--color-emerald-500, oklch(");
  });

  test("picks a lighter main shade in the dark theme, and none for neutral", () => {
    expect(stylesheet).toMatch(/:root, :host, \.light \{[^}]*--ui-primary: var\(--ui-color-primary-500\);/);
    expect(stylesheet).toMatch(/\.dark \{[^}]*--ui-primary: var\(--ui-color-primary-400\);/);
    expect(stylesheet).not.toContain("--ui-neutral:");
  });

  test("names the former neutral palette of Tailwind by its variable", () => {
    expect(uiColorsStylesheet({ neutral: "neutral" })).toContain("var(--color-old-neutral-500, ");
  });

  test("refuses a color that names no Tailwind palette", () => {
    expect(() => uiColorsStylesheet({ primary: "not-a-palette" })).toThrow(TypeError);
  });
});

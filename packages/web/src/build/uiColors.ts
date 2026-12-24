import tailwindColors from "tailwindcss/colors";
import type { Plugin } from "vite";
import type { UiColorName, UiThemeTones, UiTone } from "../config/theme.ts";

/** Import of the stylesheet of the colors, written at build time. */
const UI_COLORS_STYLESHEET = "virtual:ui-colors.css";

/** Id of the stylesheet once resolved; Vite treats it as CSS by its extension. */
const RESOLVED_STYLESHEET = `\0${UI_COLORS_STYLESHEET}`;

/** Runtime plugin of Nuxt UI that writes the colors into an inline `<style>`, which the content security policy blocks. */
const RUNTIME_COLORS_PLUGIN = /\/@nuxt\/ui\/dist\/runtime\/plugins\/colors\.js$/;

/** Vue plugin that takes the place of the runtime one: the stylesheet already holds the colors. */
const NO_OP_PLUGIN = "export default { install() {} };";

const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;

/** Black mixed into a color under the pointer or pressed. */
const PRESSED_BLACK_PERCENT = 10;

/** Color mixed into that of the page for an opaque tint, the share of the translucent tints of Nuxt UI. */
const TINT_PERCENT = 10;

/** Semantic colors by name, each to its Tailwind palette. */
type UiColors = Readonly<Record<UiColorName, string>>;

/** Tones of the colors in each theme. */
type UiTones = Readonly<Record<"light" | "dark", UiThemeTones>>;

const palettes: Readonly<Record<string, unknown>> = tailwindColors;

function shadeValue(palette: string, shade: number): string {
  const values = Object.hasOwn(palettes, palette) ? palettes[palette] : undefined;
  const value: unknown = typeof values === "object" && values !== null ? Reflect.get(values, shade) : undefined;

  if (typeof value !== "string") {
    throw new TypeError(`The palette ${palette} is not a Tailwind palette with the shade ${shade}.`);
  }

  return value;
}

/** Tailwind names its former neutral palette `old-neutral`, since `neutral` is a semantic color of Nuxt UI. */
function themeVariableOf(palette: string, shade: number): string {
  return `--color-${palette === "neutral" ? "old-neutral" : palette}-${shade}`;
}

function shadeDeclarations(name: string, palette: string): string[] {
  return SHADES.map(
    (shade) => `--ui-color-${name}-${shade}: var(${themeVariableOf(palette, shade)}, ${shadeValue(palette, shade)});`,
  );
}

/** A shade is read from the palette of the color; any other tone is a CSS color, written as it is. */
function toneValue(name: string, tone: UiTone): string {
  return typeof tone === "number" ? `var(--ui-color-${name}-${tone})` : tone;
}

/** Writes the main tone of a color, the one of a solid button under the pointer or pressed, and its opaque tint. */
function accentDeclarations(name: string, tone: UiTone): string[] {
  return [
    `--ui-${name}: ${toneValue(name, tone)};`,
    `--ui-${name}-pressed: color-mix(in oklab, var(--ui-${name}), black ${PRESSED_BLACK_PERCENT}%);`,
    `--ui-${name}-tint: color-mix(in srgb, var(--ui-${name}) ${TINT_PERCENT}%, var(--ui-bg));`,
  ];
}

function toneDeclarations({ accents, texts }: UiThemeTones): string[] {
  return [
    ...Object.entries(accents).flatMap(([name, tone]) => accentDeclarations(name, tone)),
    ...Object.entries(texts).map(([name, tone]) => `--ui-text-${name}: ${toneValue("neutral", tone)};`),
  ];
}

function block(selector: string, declarations: readonly string[]): string {
  return `  ${selector} {\n${declarations.map((declaration) => `    ${declaration}`).join("\n")}\n  }`;
}

/**
 * Writes the stylesheet of the semantic colors, the one that Nuxt UI otherwise injects at run time.
 *
 * Each color gets its eleven shades, from the variable of its Tailwind palette with the value of the palette as a
 * fallback. The tones of the themes come out of any layer, to win over the text tones of Nuxt UI.
 *
 * @param colors - Tailwind palette of each semantic color.
 * @param tones - Tones of the colors and of the secondary texts in each theme.
 * @returns The stylesheet, its shades in the `theme` layer of Tailwind.
 */
export function uiColorsStylesheet(colors: UiColors, tones: UiTones): string {
  return [
    "@layer theme {",
    block(
      ":root, :host",
      Object.entries(colors).flatMap(([name, palette]) => shadeDeclarations(name, palette)),
    ),
    "}",
    block(":root, :host, .light", toneDeclarations(tones.light)),
    block(".dark", toneDeclarations(tones.dark)),
    "",
  ].join("\n");
}

/**
 * Serves the colors of Nuxt UI as a stylesheet of the build rather than an inline style.
 *
 * The content security policy of the server allows no inline style, so the runtime plugin of Nuxt UI is replaced by
 * one that does nothing, and the application imports {@link UI_COLORS_STYLESHEET} instead.
 *
 * @param colors - Tailwind palette of each semantic color, the same that Nuxt UI is given.
 * @param tones - Tones of the colors and of the secondary texts in each theme.
 */
export function uiColorsPlugin(colors: UiColors, tones: UiTones): Plugin {
  return {
    name: "spendid:ui-colors",
    enforce: "pre",
    resolveId(id): string | undefined {
      return id === UI_COLORS_STYLESHEET ? RESOLVED_STYLESHEET : undefined;
    },
    load(id): string | undefined {
      if (id === RESOLVED_STYLESHEET) {
        return uiColorsStylesheet(colors, tones);
      }

      return RUNTIME_COLORS_PLUGIN.test(id.replaceAll("\\", "/")) ? NO_OP_PLUGIN : undefined;
    },
  };
}

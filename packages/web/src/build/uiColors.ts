import tailwindColors from "tailwindcss/colors";
import type { Plugin } from "vite";

/** Import of the stylesheet of the colors, written at build time. */
const UI_COLORS_STYLESHEET = "virtual:ui-colors.css";

/** Id of the stylesheet once resolved; Vite treats it as CSS by its extension. */
const RESOLVED_STYLESHEET = `\0${UI_COLORS_STYLESHEET}`;

/** Runtime plugin of Nuxt UI that writes the colors into an inline `<style>`, which the content security policy blocks. */
const RUNTIME_COLORS_PLUGIN = /\/@nuxt\/ui\/dist\/runtime\/plugins\/colors\.js$/;

/** Vue plugin that takes the place of the runtime one: the stylesheet already holds the colors. */
const NO_OP_PLUGIN = "export default { install() {} };";

const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;

/** Shade of each semantic color in the light theme, and in the dark one. */
const LIGHT_SHADE = 500;
const DARK_SHADE = 400;

/** Semantic colors by name, each to its Tailwind palette. */
type UiColors = Readonly<Record<string, string>>;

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

function semanticDeclarations(names: readonly string[], shade: number): string[] {
  return names.map((name) => `--ui-${name}: var(--ui-color-${name}-${shade});`);
}

function block(selector: string, declarations: readonly string[]): string {
  return `  ${selector} {\n${declarations.map((declaration) => `    ${declaration}`).join("\n")}\n  }`;
}

/**
 * Writes the stylesheet of the semantic colors, the one that Nuxt UI otherwise injects at run time.
 *
 * Each color gets its eleven shades, from the variable of its Tailwind palette with the value of the palette as a
 * fallback, and a main shade for the light and the dark theme. `neutral` has no main shade, as in Nuxt UI.
 *
 * @param colors - Tailwind palette of each semantic color.
 * @returns The stylesheet, in the `theme` layer of Tailwind.
 */
export function uiColorsStylesheet(colors: UiColors): string {
  const entries = Object.entries(colors);
  const accents = entries.map(([name]) => name).filter((name) => name !== "neutral");

  return [
    "@layer theme {",
    block(
      ":root, :host",
      entries.flatMap(([name, palette]) => shadeDeclarations(name, palette)),
    ),
    block(":root, :host, .light", semanticDeclarations(accents, LIGHT_SHADE)),
    block(".dark", semanticDeclarations(accents, DARK_SHADE)),
    "}",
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
 */
export function uiColorsPlugin(colors: UiColors): Plugin {
  return {
    name: "spendid:ui-colors",
    enforce: "pre",
    resolveId(id): string | undefined {
      return id === UI_COLORS_STYLESHEET ? RESOLVED_STYLESHEET : undefined;
    },
    load(id): string | undefined {
      if (id === RESOLVED_STYLESHEET) {
        return uiColorsStylesheet(colors);
      }

      return RUNTIME_COLORS_PLUGIN.test(id.replaceAll("\\", "/")) ? NO_OP_PLUGIN : undefined;
    },
  };
}

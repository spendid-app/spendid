/** Size of the Nuxt UI components that have one, a step above their default for readability. */
export const uiDefaultSize = "lg";

/** Semantic color of Nuxt UI, which its components name, mapped to a Tailwind palette. */
export type UiColorName = "primary" | "secondary" | "success" | "info" | "warning" | "error" | "neutral";

/**
 * Tailwind palettes behind every semantic color of Nuxt UI.
 *
 * All are listed, the defaults of Nuxt UI included, since the stylesheet of the colors is written from this list at
 * build time: a color missing here would have no value.
 */
export const uiColors = {
  primary: "emerald",
  secondary: "blue",
  success: "green",
  info: "blue",
  warning: "yellow",
  error: "red",
  neutral: "slate",
} as const satisfies Record<UiColorName, string>;

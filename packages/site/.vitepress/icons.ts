import lucide from "@iconify-json/lucide/icons.json" with { type: "json" };
import type { PageData } from "vitepress";

/** Prefix of a feature icon that names a Lucide icon, as in `lucide:users`. */
const LUCIDE_PREFIX = "lucide:";

/** Lucide icon of each kind of callout: the warnings, the dangers and the help in case of a problem. */
const CALLOUT_ICONS = {
  warning: "triangle-exclamation-point",
  danger: "octagon-exclamation-point",
  help: "life-buoy",
};

type Feature = {
  icon?: unknown;
};

/** Writes a Lucide icon as SVG, square, with the given side in pixels. */
export function lucideSvg(name: string, size = 24): string {
  const icon = Object.entries(lucide.icons).find(([key]) => key === name)?.[1];

  if (icon === undefined) {
    throw new Error(`There is no Lucide icon named ${name}.`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lucide.width} ${lucide.height}" width="${size}" height="${size}" aria-hidden="true">${icon.body}</svg>`;
}

/** Writes the style that gives each kind of callout its icon, as the variable that the theme uses as a mask. */
export function calloutIconStyle(): string {
  const variables = Object.entries(CALLOUT_ICONS).map(
    ([kind, name]) => `--spendid-icon-${kind}:url("data:image/svg+xml,${encodeURIComponent(lucideSvg(name))}")`,
  );

  return `:root{${variables.join(";")}}`;
}

/** Replaces the Lucide names of the home page features with their SVG, at build time. */
export function inlineFeatureIcons(page: PageData): void {
  const features: Feature[] = page.frontmatter["features"] ?? [];

  for (const feature of features) {
    if (typeof feature.icon === "string" && feature.icon.startsWith(LUCIDE_PREFIX)) {
      feature.icon = lucideSvg(feature.icon.slice(LUCIDE_PREFIX.length));
    }
  }
}

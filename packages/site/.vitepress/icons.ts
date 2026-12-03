import lucide from "@iconify-json/lucide/icons.json" with { type: "json" };
import type { PageData } from "vitepress";

/** Prefix of a feature icon that names a Lucide icon, as in `lucide:users`. */
const LUCIDE_PREFIX = "lucide:";

type Feature = {
  icon?: unknown;
};

function lucideSvg(name: string): string {
  const icon = Object.entries(lucide.icons).find(([key]) => key === name)?.[1];

  if (icon === undefined) {
    throw new Error(`There is no Lucide icon named ${name}.`);
  }

  return `<svg viewBox="0 0 ${lucide.width} ${lucide.height}" width="24" height="24" aria-hidden="true">${icon.body}</svg>`;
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

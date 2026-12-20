import { getIcon } from "@iconify/vue";

/** The app names an icon `i-tabler-pencil` where Iconify names it `tabler:pencil`. */
const APP_ICON_NAME = /^i-(?<collection>[a-z0-9]+)-(?<name>.+)$/u;

/** What draws an icon in an `<svg>` of its own. */
export interface IconDrawing {
  viewBox: string;
  /** The SVG content of the icon, from the collections bundled with the app, never from what a user wrote. */
  body: string;
}

const EMPTY_DRAWING: IconDrawing = { viewBox: "0 0 24 24", body: "" };

/**
 * Gives what draws an icon of the app, read once from its collection.
 *
 * An `<svg>` drawn from it in each row of a long list costs far less than an icon component or an SVG `<use>`.
 */
export function iconDrawing(appName: string): IconDrawing {
  const { collection, name } = APP_ICON_NAME.exec(appName)?.groups ?? {};
  const icon = collection === undefined || name === undefined ? undefined : getIcon(`${collection}:${name}`);

  return icon === undefined || icon === null
    ? EMPTY_DRAWING
    : { viewBox: `${icon.left} ${icon.top} ${icon.width} ${icon.height}`, body: icon.body };
}

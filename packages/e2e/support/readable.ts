import type { Page } from "playwright/test";

/** Elements that are drawn one over the other, by selector. */
const SELECTORS = {
  /** Heading of a day in the list of the expenses. */
  heading: "[data-test=day]",
  /** Copy of the heading of the day at the top, which stays over it. */
  stuckHeading: "[data-test=stuck-day]",
  /** Dialog, which may open another one over it. */
  dialog: "[role=dialog]",
} as const;

/** Property that holds the color of the halo of a card, at its strongest. */
const HALO_COLOR = "--spotlight-color";

/** How a browser writes the color of an element without a background. */
const TRANSPARENT = "rgba(0, 0, 0, 0)";

/** Thickness under which a painted pseudo-element is a line beside the text and not its background. */
const LINE_PX = 2;

/**
 * Draws the page so that axe can tell the background of every text, which it does not when a pseudo-element paints it.
 *
 * - The background that a pseudo-element paints under a whole element becomes the background of that element. The halo of
 *   a card, a gradient, becomes its strongest color everywhere, which is the worst case for the text.
 * - The lines that a pseudo-element draws are removed.
 * - The texts that nobody can read there are hidden: the heading of a day under its copy, which is checked, and the dialog
 *   under another one, which is a screen of its own.
 *
 * What it does not know how to draw stays as it is, and axe reports it as undecided. The page is only good to be checked
 * afterwards: load it again to go on.
 *
 * @param page - Page to draw again.
 */
export async function drawPlainBackgrounds(page: Page): Promise<void> {
  await page.evaluate(
    ({ selectors, haloColor, linePx, transparent }) => {
      const pseudoElements = ["before", "after"] as const;
      const plain = new CSSStyleSheet();

      for (const pseudo of pseudoElements) {
        plain.insertRule(`[data-plain-${pseudo}]::${pseudo} { display: none !important; }`);
      }

      const flatten = (element: HTMLElement, pseudo: (typeof pseudoElements)[number]): void => {
        const paint = getComputedStyle(element, `::${pseudo}`);
        const own = getComputedStyle(element);
        const [width, height] = [Number.parseFloat(paint.width), Number.parseFloat(paint.height)];
        const halo = paint.backgroundImage === "none" ? "" : own.getPropertyValue(haloColor);

        if (paint.content === "none" || (paint.backgroundColor === transparent && halo === "")) {
          return;
        }

        const isLine = Math.min(width, height) <= linePx;
        const isUnderAll = width >= element.offsetWidth - linePx && height >= element.offsetHeight - linePx;
        // A tint over a background of the element would need both to be mixed.
        const canReplace = halo !== "" || own.backgroundColor === transparent;

        if (!isLine && !(isUnderAll && canReplace)) {
          return;
        }

        if (!isLine) {
          element.style.setProperty("transition", "none", "important");
          element.style.setProperty("background-color", halo === "" ? paint.backgroundColor : halo, "important");
        }

        element.setAttribute(`data-plain-${pseudo}`, "");
      };

      for (const element of document.querySelectorAll<HTMLElement>("body *")) {
        // An icon has no text over it.
        if (element instanceof HTMLElement) {
          pseudoElements.forEach((pseudo) => {
            flatten(element, pseudo);
          });
        }
      }

      document.adoptedStyleSheets.push(plain);

      const copy = document.querySelector(selectors.stuckHeading)?.getBoundingClientRect();
      const coveredHeadings = [...document.querySelectorAll<HTMLElement>(selectors.heading)].filter((heading) => {
        const { top, bottom } = heading.getBoundingClientRect();

        return copy !== undefined && top >= copy.top - linePx && bottom <= copy.bottom + linePx;
      });
      const dialogs = [...document.querySelectorAll<HTMLElement>(selectors.dialog)];
      // A dialog is under another one that shows at its own center, inside the first one.
      const coveredDialogs = dialogs.filter((dialog) => {
        const { left, right, top, bottom } = dialog.getBoundingClientRect();

        return dialogs.some((other) => {
          const box = other.getBoundingClientRect();
          const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
          const isInside = x >= left && x <= right && y >= top && y <= bottom;

          return other !== dialog && isInside && other.contains(document.elementFromPoint(x, y));
        });
      });

      for (const covered of [...coveredHeadings, ...coveredDialogs]) {
        covered.style.setProperty("visibility", "hidden", "important");
      }
    },
    { selectors: SELECTORS, haloColor: HALO_COLOR, linePx: LINE_PX, transparent: TRANSPARENT },
  );
}

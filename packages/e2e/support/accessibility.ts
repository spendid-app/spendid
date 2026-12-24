import { AxeBuilder } from "@axe-core/playwright";
import { expect } from "playwright/test";
import type { Page } from "playwright/test";
import { drawPlainBackgrounds } from "./readable";

/** Rules of WCAG 2.2 at the levels A and AA. */
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Rule on the contrast of the texts, the only one that depends on the theme. */
const CONTRAST_RULE = "color-contrast";

/** How many times the contrast is checked again when axe could not tell that of every text. */
const CONTRAST_RETRIES = 2;

/** Menu that keeps the focus until it closes. */
const OPEN_MENU = "[role=menu]";

type AxeResults = Awaited<ReturnType<AxeBuilder["analyze"]>>;

/** Rule with the elements that break it, or that axe could not judge. */
type Finding = { readonly rule: string; readonly help: string; readonly elements: readonly string[] };

/** Prepares a check of the page, or of the open menu alone if there is one. */
async function buildCheck(page: Page): Promise<AxeBuilder> {
  const builder = new AxeBuilder({ page });

  return (await page.locator(OPEN_MENU).isVisible()) ? builder.include(OPEN_MENU) : builder;
}

async function checkContrast(page: Page): Promise<AxeResults> {
  await drawPlainBackgrounds(page);

  const builder = await buildCheck(page);

  return await builder.withRules([CONTRAST_RULE]).analyze();
}

function findingsOf(results: AxeResults["violations"]): Finding[] {
  return results.map(({ id, help, nodes }) => ({
    rule: id,
    help,
    elements: nodes.map(({ target, failureSummary }) => `${target.join(" ")}: ${failureSummary ?? ""}`),
  }));
}

/**
 * Checks that the page as it shows now breaks no WCAG 2.2 AA rule that axe can verify, except the contrast of its texts.
 *
 * An open menu is checked alone: it keeps the focus, but axe only sees that the page behind it is hidden with its links.
 *
 * The failure lists each broken rule with the elements that break it, and lets the test go on to its next screen.
 *
 * @param page - Page to check, once what it shows is stable.
 * @param screen - Name of the screen, for the failure.
 */
export async function expectAccessible(page: Page, screen: string): Promise<void> {
  const builder = await buildCheck(page);
  const { violations } = await builder.withTags(WCAG_TAGS).disableRules([CONTRAST_RULE]).analyze();

  expect.soft(findingsOf(violations), `Accessibility of ${screen}`).toEqual([]);
}

/**
 * Checks the contrast of every text of the page as it shows now, or of the open menu alone.
 *
 * A text whose contrast axe cannot tell fails as one that lacks contrast: nothing would check it otherwise. The page is
 * drawn again for the check (`drawPlainBackgrounds`): load it again to go on.
 *
 * @param page - Page to check, once what it shows is stable.
 * @param screen - Name of the screen, for the failure.
 */
export async function expectReadable(page: Page, screen: string): Promise<void> {
  let { violations, incomplete } = await checkContrast(page);

  // What the page shows late, such as the groups of the sidebar, was not drawn again yet.
  for (let retry = 0; incomplete.length > 0 && retry < CONTRAST_RETRIES; retry += 1) {
    ({ violations, incomplete } = await checkContrast(page));
  }

  expect.soft(findingsOf(violations), `Texts of ${screen} that lack contrast`).toEqual([]);
  expect.soft(findingsOf(incomplete), `Texts of ${screen} whose contrast is unknown`).toEqual([]);
}

import { AxeBuilder } from "@axe-core/playwright";
import { expect } from "playwright/test";
import type { Page } from "playwright/test";

/** Rules of WCAG 2.2 at the levels A and AA. */
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Rule on the contrast of the texts, the only one that depends on the theme. */
const CONTRAST_RULE = "color-contrast";

/** Menu that keeps the focus until it closes. */
const OPEN_MENU = "[role=menu]";

type AxeResults = Awaited<ReturnType<AxeBuilder["analyze"]>>;

/** Rule with the elements that break it. */
type Finding = { readonly rule: string; readonly help: string; readonly elements: readonly string[] };

/** Counts the animations of the page that are going to end, asked in the page: a loading icon turns forever. */
function countEndingAnimations(): number {
  return document
    .getAnimations()
    .filter(({ playState, effect }) => playState === "running" && effect?.getComputedTiming().endTime !== Infinity)
    .length;
}

/**
 * Prepares a check of the page, or of the open menu alone if there is one.
 *
 * It waits for the animations to end: a dialog that fades in mixes its colors with those of the page behind it.
 */
async function buildCheck(page: Page): Promise<AxeBuilder> {
  await expect.poll(async () => await page.evaluate(countEndingAnimations), "Animations in progress").toBe(0);

  const builder = new AxeBuilder({ page });

  return (await page.locator(OPEN_MENU).isVisible()) ? builder.include(OPEN_MENU) : builder;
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
 * Checks the contrast of the texts of the page as it shows now, or of the open menu alone.
 *
 * A text whose contrast axe cannot tell passes: one over a background that a pseudo-element draws, such as the halo of
 * the card of a visitor, or one under another element.
 *
 * @param page - Page to check, once what it shows is stable.
 * @param screen - Name of the screen, for the failure.
 */
export async function expectReadable(page: Page, screen: string): Promise<void> {
  const builder = await buildCheck(page);
  const { violations } = await builder.withRules([CONTRAST_RULE]).analyze();

  expect.soft(findingsOf(violations), `Texts of ${screen} that lack contrast`).toEqual([]);
}

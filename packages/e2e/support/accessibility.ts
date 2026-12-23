import { AxeBuilder } from "@axe-core/playwright";
import { expect } from "playwright/test";
import type { Page } from "playwright/test";

/** Rules of WCAG 2.2 at the levels A and AA. */
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Rule on the contrast of the texts, the only one that depends on the theme. */
const CONTRAST_RULE = "color-contrast";

/** Menu that keeps the focus until it closes. */
const OPEN_MENU = "[role=menu]";

/** Rules that a check runs: those on the contrast of the texts, or all the others. */
export type AccessibilityRules = "contrast" | "structure";

/**
 * Checks that the page as it shows now breaks no WCAG 2.2 AA rule that axe can verify.
 *
 * An open menu is checked alone: it keeps the focus, but axe only sees that the page behind it is hidden with its links.
 *
 * The failure lists each broken rule with the elements that break it, and lets the test go on to its next screen.
 *
 * @param page - Page to check, once what it shows is stable.
 * @param screen - Name of the screen, for the failure.
 * @param rules - Rules to check.
 */
export async function expectAccessible(page: Page, screen: string, rules: AccessibilityRules): Promise<void> {
  const builder = new AxeBuilder({ page });

  if (await page.locator(OPEN_MENU).isVisible()) {
    builder.include(OPEN_MENU);
  }

  const { violations } = await (
    rules === "contrast"
      ? builder.withRules([CONTRAST_RULE])
      : builder.withTags(WCAG_TAGS).disableRules([CONTRAST_RULE])
  ).analyze();
  const broken = violations.map(({ id, help, nodes }) => ({
    rule: id,
    help,
    elements: nodes.map(({ target, failureSummary }) => `${target.join(" ")}: ${failureSummary ?? ""}`),
  }));

  expect.soft(broken, `Accessibility of ${screen}`).toEqual([]);
}

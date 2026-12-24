import type { Page } from "playwright/test";
import { GROUP_REQUESTS, INVITATION_REQUESTS, UNKNOWN_ID } from "../support/config";
import { leaveToOverview, stateHeading, visitGroup } from "../support/screens";
import { expect, prepareGroup, test } from "../support/test";
import type { PreparedGroup } from "../support/test";
import type { MessageKey } from "../support/text";
import { text } from "../support/text";

/** Screen that shows nothing but why, and how to bring it up with a group of the account. */
type DeadEnd = {
  readonly name: string;
  readonly title: MessageKey;
  readonly open: (page: Page, group: PreparedGroup) => Promise<unknown>;
};

const DEAD_ENDS: readonly DeadEnd[] = [
  {
    name: "an address that does not exist",
    title: "notFound.title",
    open: async (page) => await page.goto("/there-is-nothing-here"),
  },
  {
    name: "a group that is not available",
    title: "sync.gone",
    open: async (page) => {
      await visitGroup(page, UNKNOWN_ID);
    },
  },
  {
    name: "a group that fails to load",
    title: "states.errorTitle",
    open: async (page, group) => {
      await page.route(GROUP_REQUESTS, async (route) => await route.abort());
      await visitGroup(page, group.id);
    },
  },
  {
    name: "an invitation that is not valid",
    title: "join.invalidTitle",
    open: async (page) => await page.goto("/join/unknown"),
  },
  {
    name: "an invitation that fails to load",
    title: "states.errorTitle",
    open: async (page) => {
      await page.route(INVITATION_REQUESTS, async (route) => await route.abort());
      await page.goto("/join/unknown");
    },
  },
];

for (const { name, title, open } of DEAD_ENDS) {
  test(`${name} says so and leads back to the overview`, async ({ alice }) => {
    const { page } = alice;
    const group = await prepareGroup(alice, { title: "Lisbon" });

    await open(page, group);
    await expect(stateHeading(page, text(title))).toBeVisible();
    await leaveToOverview(page, "Lisbon");
  });
}

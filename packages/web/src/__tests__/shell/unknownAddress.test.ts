import type { VueWrapper } from "@vue/test-utils";
import { http } from "msw";
import { describe, expect, test, vi } from "vitest";
import enUS from "../../locales/en-US.json";
import { API_URL, errorResponse, useMockedApi } from "../support/api";
import { ITALY, mountShellAt, setWindowWidth, shellHandlers, useCleanBrowser, WIDTHS } from "../support/shell";

const server = useMockedApi();
useCleanBrowser();

/** The addresses that the links of a page open, by the text of each link. */
function linksOf(wrapper: VueWrapper): Record<string, string | undefined> {
  return Object.fromEntries(wrapper.findAll("a").map((link) => [link.text(), link.attributes("href")]));
}

describe("an unknown address", () => {
  test.each(["/nowhere", "/groups/new/x", `/groups/${ITALY.id}/nothing`])(
    "says that the page %s does not exist, and leads back to the overview",
    async (path) => {
      server.use(...shellHandlers());

      const { wrapper } = await mountShellAt(path);

      expect(wrapper.text()).toContain(enUS.notFound.title);
      expect(linksOf(wrapper)).toHaveProperty([enUS.notFound.toOverview], "/");
    },
  );

  test("says so to a visitor without a session, without sending them to sign in", async () => {
    server.use(http.get(`${API_URL}/*`, () => errorResponse(401, "unauthenticated")));

    const { wrapper, router } = await mountShellAt("/nowhere");

    expect(wrapper.text()).toContain(enUS.notFound.title);
    expect(router.currentRoute.value.fullPath).toBe("/nowhere");
  });
});

describe("the address of a group with a malformed identifier", () => {
  test.each(["not-a-uuid", ITALY.id.slice(0, 20)])("says that the group %s is not available", async (groupId) => {
    setWindowWidth(WIDTHS.large);
    server.use(
      http.get(`${API_URL}/groups/${groupId}/snapshot`, () => errorResponse(400, "invalid_request")),
      ...shellHandlers(),
    );

    const { wrapper } = await mountShellAt(`/groups/${groupId}/expenses`);

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.sync.gone);
    });
    expect(wrapper.text()).not.toContain(enUS.states.errorTitle);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });
});

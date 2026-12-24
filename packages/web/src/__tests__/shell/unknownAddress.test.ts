import { flushPromises } from "@vue/test-utils";
import { http } from "msw";
import { describe, expect, test, vi } from "vitest";
import enUS from "../../locales/en-US.json";
import { API_URL, errorResponse, useMockedApi } from "../support/api";
import { ITALY, mountShellAt, setWindowWidth, shellHandlers, useCleanBrowser, WIDTHS } from "../support/shell";

const server = useMockedApi();
useCleanBrowser();

describe("an unknown address", () => {
  test.each(["/nowhere", "/groups/new/x", `/groups/${ITALY.id}/nothing`])(
    "says that the page %s does not exist, and leads back to the overview",
    async (path) => {
      server.use(...shellHandlers());

      const { wrapper } = await mountShellAt(path);

      expect(wrapper.get("h1").text()).toBe(enUS.notFound.title);
      expect(wrapper.get('main a[href="/"]').text()).toBe(enUS.notFound.toOverview);
    },
  );

  test("says so to a visitor without a session, without sending them to sign in", async () => {
    const requested: string[] = [];
    server.use(
      // Records each request, and leaves the answer to the next handlers.
      http.get(`${API_URL}/*`, ({ request }) => {
        requested.push(request.url);
      }),
      http.get(`${API_URL}/users/me`, () => errorResponse(401, "unauthenticated")),
      http.get(`${API_URL}/groups`, () => errorResponse(401, "unauthenticated")),
    );

    const { wrapper, router } = await mountShellAt("/nowhere");
    await vi.waitFor(() => {
      expect(requested).toContain(`${API_URL}/server`);
    });
    await flushPromises();

    expect(requested).toEqual([`${API_URL}/server`]);
    expect(wrapper.get("h1").text()).toBe(enUS.notFound.title);
    expect(router.currentRoute.value.fullPath).toBe("/nowhere");
  });
});

describe("the address of a group with a malformed identifier", () => {
  test.each(["not-a-uuid", ITALY.id.slice(0, 20)])("says that the group %s is not available", async (groupId) => {
    setWindowWidth(WIDTHS.large);
    server.use(
      // As the server does: the 404 of the shell handlers would say that the group is gone without the fix.
      http.get(`${API_URL}/groups/${groupId}/snapshot`, () => errorResponse(400, "invalid_request")),
      ...shellHandlers(),
    );

    const { wrapper } = await mountShellAt(`/groups/${groupId}/expenses`);

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.sync.gone);
    });
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });
});

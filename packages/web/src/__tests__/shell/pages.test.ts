import { describe, expect, test, vi } from "vitest";
import enUS from "../../locales/en-US.json";
import { ROUTE_NAMES } from "../../router/names";
import { useMockedApi } from "../support/api";
import { losePage } from "../support/lostPages";
import { ITALY, mountShellAt, setWindowWidth, shellHandlers, useCleanBrowser, WIDTHS } from "../support/shell";

const server = useMockedApi();
useCleanBrowser();

describe("a modal opened directly by its address", () => {
  test.each(["/account", "/groups/new", "/join"])("shows the overview under %s", async (path) => {
    setWindowWidth(WIDTHS.normal);
    server.use(...shellHandlers());

    const { wrapper } = await mountShellAt(path);

    await vi.waitFor(() => {
      expect(wrapper.get("main h1").text()).toBe(enUS.home.title);
    });
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });
});

describe("a modal opened over a page", () => {
  test.each(["/account", "/groups/new", "/join"])(
    "opens %s without the overview, which it does not show",
    async (path) => {
      setWindowWidth(WIDTHS.normal);
      server.use(...shellHandlers());
      const { router } = await mountShellAt(`/groups/${ITALY.id}/expenses`);
      losePage(server, router, ROUTE_NAMES.home);

      await router.push(path);

      await vi.waitFor(() => {
        expect(document.querySelector('[role="dialog"]')).not.toBeNull();
      });
      expect(router.currentRoute.value.fullPath).toBe(path);
    },
  );
});

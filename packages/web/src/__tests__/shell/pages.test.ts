import { describe, expect, test, vi } from "vitest";
import enUS from "../../locales/en-US.json";
import { useMockedApi } from "../support/api";
import { mountShellAt, setWindowWidth, shellHandlers, useCleanBrowser, WIDTHS } from "../support/shell";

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

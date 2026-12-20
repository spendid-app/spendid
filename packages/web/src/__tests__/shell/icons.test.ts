import { icons as tabler } from "@iconify-json/tabler";
import ui from "@nuxt/ui/vue-plugin";
import UIcon from "@nuxt/ui/components/Icon.vue";
import { mount } from "@vue/test-utils";
import { afterAll, describe, expect, test, vi } from "vitest";
import { nextTick } from "vue";
import { appIcons, uiIcons } from "../../config/icons";
import { iconsWithoutApi } from "../../plugins/icons";

/** Signature of a `fetch` call, without the static properties of `typeof fetch`. */
type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

// Iconify captures `fetch` when its module loads, so the spy is installed before any import.
const fetchSpy = vi.hoisted(() => {
  const spy = vi.fn<Fetch>(() => Promise.reject(new Error("Network access is forbidden.")));

  vi.stubGlobal("fetch", spy);

  return spy;
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe("iconsWithoutApi", () => {
  test("never queries the Iconify API for an icon that is not bundled", async () => {
    vi.useFakeTimers();
    mount(UIcon, { props: { name: "i-tabler-not-a-bundled-icon" }, global: { plugins: [ui, iconsWithoutApi] } });
    await nextTick();
    await vi.runAllTimersAsync();
    vi.useRealTimers();

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("icon names", () => {
  const TABLER_PREFIX = "i-tabler-";
  const tablerNames = new Set([...Object.keys(tabler.icons), ...Object.keys(tabler.aliases ?? {})]);

  test.each([...Object.values(uiIcons), ...Object.values(appIcons)])("%s is a Tabler icon", (icon) => {
    expect(icon.startsWith(TABLER_PREFIX)).toBe(true);
    expect(tablerNames.has(icon.slice(TABLER_PREFIX.length))).toBe(true);
  });
});

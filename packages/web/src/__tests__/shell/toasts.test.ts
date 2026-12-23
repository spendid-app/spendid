import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { afterEach, describe, expect, test, vi } from "vitest";
import { defineComponent, h, type Component } from "vue";
import { useToasts, type AppToast } from "../../composables/shell/toasts";
import { ACTION_TOAST_DURATION_MS, TOAST_STYLES, type ToastType } from "../../config/toasts";
import { mountAppAt, useMockedApi } from "../support/api";
import {
  clearToasts,
  iconMarkup,
  toastDurations,
  toastElements,
  toastIconMarkup,
  untilToastOf,
} from "../support/toasts";

useMockedApi();

enableAutoUnmount(afterEach);
afterEach(clearToasts);

const TOAST_TYPES: readonly ToastType[] = ["success", "info", "warning", "error"];

/** A page that shows the given toast as soon as it opens. */
function toastProbe(toast: AppToast): Component {
  return defineComponent(function ToastProbe() {
    useToasts().showToast(toast);

    return () => h("p", "probe");
  });
}

describe("useToasts", () => {
  test.each(TOAST_TYPES)("shows a %s toast with its icon, its title and its description", async (type) => {
    await mountAppAt(toastProbe({ type, title: `Title of ${type}`, description: `Description of ${type}` }));

    await vi.waitFor(() => {
      expect(toastElements()).toHaveLength(1);
    });
    const [toast] = toastElements();
    expect(toast?.querySelector('[data-slot="title"]')?.textContent).toBe(`Title of ${type}`);
    expect(toast?.querySelector('[data-slot="description"]')?.textContent).toBe(`Description of ${type}`);
    expect(toastIconMarkup(toast)).toBe(await iconMarkup(TOAST_STYLES[type].icon));
    expect(toast?.querySelector('svg[data-slot="icon"]')?.classList).toContain(`text-${TOAST_STYLES[type].color}`);
  });

  test("floats the toasts at the bottom right, in a region that assistive technology announces", async () => {
    await mountAppAt(toastProbe({ type: "info", title: "Title" }));

    await vi.waitFor(() => {
      expect(toastElements()).toHaveLength(1);
    });
    const viewport = document.body.querySelector('[data-slot="viewport"]');
    expect(viewport?.classList).toContain("bottom-4");
    expect(viewport?.classList).toContain("right-4");
    expect(viewport?.closest('[role="region"]')?.getAttribute("aria-label")).toBeTruthy();
  });

  test.each(TOAST_TYPES)("dismisses a %s toast", async (type) => {
    await mountAppAt(toastProbe({ type, title: `Title of ${type}` }));
    await vi.waitFor(() => {
      expect(toastElements()).toHaveLength(1);
    });

    toastElements()[0]?.querySelector<HTMLButtonElement>("button")?.click();
    await flushPromises();

    await vi.waitFor(() => {
      expect(toastElements()).toHaveLength(0);
    });
  });

  test.each(TOAST_TYPES)("keeps a %s toast for the delay of its type", async (type) => {
    await mountAppAt(toastProbe({ type, title: "Title" }));
    await untilToastOf(type);

    expect(toastDurations()).toEqual([TOAST_STYLES[type].durationMs]);
  });

  test.each(TOAST_TYPES)("keeps a %s toast with an action for the delay of the actions", async (type) => {
    await mountAppAt(toastProbe({ type, title: "Title", action: { label: "Undo", run: vi.fn() } }));
    await untilToastOf(type);

    expect(toastDurations()).toEqual([ACTION_TOAST_DURATION_MS]);
  });

  test("keeps a success toast longer when it has an action", () => {
    expect(ACTION_TOAST_DURATION_MS).toBeGreaterThan(TOAST_STYLES.success.durationMs);
  });

  test("runs the action that a toast offers", async () => {
    const run = vi.fn();
    await mountAppAt(toastProbe({ type: "info", title: "Title", action: { label: "Undo", run } }));
    const toast = await untilToastOf("info");

    [...toast.querySelectorAll("button")].find((button) => button.textContent.trim() === "Undo")?.click();

    expect(run).toHaveBeenCalledOnce();
  });

  test("announces an error at once and a success politely", () => {
    expect(TOAST_STYLES.error.announcement).toBe("foreground");
    expect(TOAST_STYLES.success.announcement).toBe("background");
  });

  test("keeps a toast that matters longer on the screen", () => {
    const durations = TOAST_TYPES.map((type) => TOAST_STYLES[type].durationMs);

    expect(durations).toEqual(durations.toSorted((first, second) => first - second));
  });
});

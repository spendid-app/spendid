import { enableAutoUnmount } from "@vue/test-utils";
import { afterEach, describe, expect, test, vi } from "vitest";
import { defineComponent, h, type Component } from "vue";
import { useToasts, type AppToast } from "../../composables/shell/toasts";
import { ACTION_TOAST_DURATION_MS, type ToastType } from "../../config/toasts";
import { mountAppAt, useMockedApi } from "../support/api";
import { clearToasts, toastDurations, untilToastOf } from "../support/toasts";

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
  test.each(TOAST_TYPES)("keeps a %s toast with an action for the delay of the actions", async (type) => {
    await mountAppAt(toastProbe({ type, title: "Title", action: { label: "Undo", run: vi.fn() } }));
    await untilToastOf(type);

    expect(toastDurations()).toEqual([ACTION_TOAST_DURATION_MS]);
  });

  test("runs the action that a toast offers", async () => {
    const run = vi.fn();
    await mountAppAt(toastProbe({ type: "info", title: "Title", action: { label: "Undo", run } }));
    const toast = await untilToastOf("info");

    [...toast.querySelectorAll("button")].find((button) => button.textContent.trim() === "Undo")?.click();

    expect(run).toHaveBeenCalledOnce();
  });
});

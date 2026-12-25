import { enableAutoUnmount } from "@vue/test-utils";
import { afterEach, describe, expect, test, vi } from "vitest";
import { defineComponent, h, type Component } from "vue";
import { useToasts, type AppToast } from "../../composables/shell/toasts";
import { ACTION_TOAST_DURATION_MS } from "../../config/toasts";
import { mountAppAt, useMockedApi } from "../support/api";
import { announcerOf, clearToasts, pressToastAction, toastDurations, untilToastOf } from "../support/toasts";

useMockedApi();

enableAutoUnmount(afterEach);
afterEach(clearToasts);

/** A page that shows the given toast as soon as it opens. */
function toastProbe(toast: AppToast): Component {
  return defineComponent(function ToastProbe() {
    useToasts().showToast(toast);

    return () => h("p", "probe");
  });
}

describe("useToasts", () => {
  test("keeps a toast with an action for the delay of the actions", async () => {
    await mountAppAt(toastProbe({ type: "success", title: "Title", action: { label: "Undo", run: vi.fn() } }));
    await untilToastOf("success");

    expect(toastDurations()).toEqual([ACTION_TOAST_DURATION_MS]);
  });

  test("tells a screen reader each toast, the same one again too", async () => {
    const { wrapper } = await mountAppAt(toastProbe({ type: "success", title: "Title", description: "Description" }));
    const announcer = announcerOf("polite");
    await vi.waitFor(() => {
      expect(announcer.textContent).toBe("Title Description");
    });

    wrapper.vm.$.appContext.app
      .runWithContext(() => useToasts())
      .showToast({
        type: "success",
        title: "Title",
        description: "Description",
      });

    await vi.waitFor(() => {
      expect([...announcer.children].map(({ textContent }) => textContent)).toEqual([
        "Title Description",
        "Title Description",
      ]);
    });
  });

  test("runs the action that a toast offers", async () => {
    const run = vi.fn();
    await mountAppAt(toastProbe({ type: "info", title: "Title", action: { label: "Undo", run } }));

    pressToastAction(await untilToastOf("info"), "Undo");

    expect(run).toHaveBeenCalledOnce();
  });
});

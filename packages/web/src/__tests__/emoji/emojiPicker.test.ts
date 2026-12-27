import UApp from "@nuxt/ui/components/App.vue";
import ui from "@nuxt/ui/vue-plugin";
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { afterEach, describe, expect, test, vi } from "vitest";
import { h } from "vue";
import EmojiPicker from "../../components/emoji/EmojiPicker.vue";
import { createAppI18n } from "../../i18n";
import { stubPointer } from "../support/browser";
import { press, screen } from "../support/screen";

enableAutoUnmount(afterEach);
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("EmojiPicker", () => {
  test("focuses its panel on a touch screen, not its search, which would open the virtual keyboard", async () => {
    stubPointer("coarse");
    mount(UApp, {
      attachTo: document.body,
      slots: { default: () => h(EmojiPicker, { label: "Icon", modelValue: "" }) },
      global: { plugins: [createPinia(), createAppI18n(), ui] },
    });

    await press("emoji-picker");

    await vi.waitFor(() => {
      const search = screen().get('[data-test="emoji-search"]').element;
      const panel = search.closest('[role="dialog"]');

      expect(panel?.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(search);
    });
  });
});

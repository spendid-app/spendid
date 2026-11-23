import ui from "@nuxt/ui/vue-plugin";
import { mount } from "@vue/test-utils";
import { describe, expect, test } from "vitest";
import { createAppI18n } from "../i18n";
import enUS from "../locales/en-US.json";
import HomePage from "../pages/HomePage.vue";

describe("HomePage", () => {
  test("shows the application name and tagline from the source locale", () => {
    const wrapper = mount(HomePage, { global: { plugins: [createAppI18n(), ui] } });

    expect(wrapper.get("h1").text()).toBe(enUS.home.title);
    expect(wrapper.text()).toContain(enUS.home.tagline);
  });
});

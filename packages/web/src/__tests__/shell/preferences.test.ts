import { flushPromises } from "@vue/test-utils";
import { describe, expect, test, vi } from "vitest";
import { LOCALE_STORAGE_KEY } from "../../config/i18n";
import { localeAutonym, matchLocale } from "../../i18n";
import enUS from "../../locales/en-US.json";
import frFR from "../../locales/fr-FR.json";
import { useMockedApi } from "../support/api";
import {
  WIDTHS,
  mountShellAt,
  setBrowserLanguages,
  setWindowWidth,
  shellHandlers,
  useCleanBrowser,
} from "../support/shell";
import { usePreferencesStore } from "../../stores/preferences";

const server = useMockedApi();
useCleanBrowser();

async function mountHome(): Promise<Awaited<ReturnType<typeof mountShellAt>>> {
  setWindowWidth(WIDTHS.phone);
  server.use(...shellHandlers());

  return mountShellAt("/");
}

describe("matchLocale", () => {
  test("takes the first language the application ships, exactly or by its language", () => {
    expect(matchLocale(["fr-FR", "en-US"])).toBe("fr-FR");
    expect(matchLocale(["fr-CA"])).toBe("fr-FR");
    expect(matchLocale(["fr"])).toBe("fr-FR");
    expect(matchLocale(["de-DE", "en-GB", "fr-FR"])).toBe("en-US");
  });

  test("falls back to the source locale when no language matches", () => {
    expect(matchLocale(["de-DE", "ja"])).toBe("en-US");
    expect(matchLocale([])).toBe("en-US");
    expect(matchLocale(["not a language tag"])).toBe("en-US");
  });
});

describe("localeAutonym", () => {
  test("names each locale in its own language", () => {
    expect(localeAutonym("en-US")).toBe("English");
    expect(localeAutonym("fr-FR")).toBe("Français");
  });
});

describe("theme", () => {
  test("follows the system until the user chooses one", async () => {
    const { wrapper } = await mountHome();

    expect(usePreferencesStore().theme).toBe("system");
    wrapper.unmount();
  });

  test("keeps the dark theme chosen by the user", async () => {
    const first = await mountHome();
    usePreferencesStore().theme = "dark";
    await flushPromises();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    first.wrapper.unmount();
    document.documentElement.className = "";

    await mountHome();

    expect(usePreferencesStore().theme).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  test("keeps the light theme chosen by the user", async () => {
    const first = await mountHome();
    usePreferencesStore().theme = "light";
    first.wrapper.unmount();

    await mountHome();

    expect(usePreferencesStore().theme).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });
});

describe("language", () => {
  test("follows the languages of the browser", async () => {
    setBrowserLanguages(["fr-CA", "en-US"]);
    const { wrapper } = await mountHome();

    expect(document.documentElement.lang).toBe("fr-FR");
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(frFR.home.title);
    });
  });

  test("keeps the language chosen by the user over the browser's", async () => {
    setBrowserLanguages(["fr-FR"]);
    const first = await mountHome();
    usePreferencesStore().localePreference = "en-US";
    first.wrapper.unmount();

    const { wrapper } = await mountHome();

    expect(document.documentElement.lang).toBe("en-US");
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.home.title);
    });
  });

  test("follows the browser again when the stored choice is not a known locale", async () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, "xx-XX");
    setBrowserLanguages(["fr-FR"]);
    await mountHome();

    expect(usePreferencesStore().localePreference).toBe("system");
    expect(document.documentElement.lang).toBe("fr-FR");
  });
});

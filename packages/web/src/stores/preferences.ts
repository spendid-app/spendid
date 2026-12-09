import { useColorMode, useLocalStorage, usePreferredLanguages } from "@vueuse/core";
import { defineStore } from "pinia";
import { computed, type ComputedRef, type WritableComputedRef } from "vue";
import { LOCALE_STORAGE_KEY, type AppLocale } from "../config/i18n";
import { isAppLocale, matchLocale } from "../i18n";

/** Theme chosen on this device; `system` follows the color scheme of the system. */
export type ThemePreference = "system" | "light" | "dark";

/** Language chosen on this device; `system` follows the languages of the browser. */
export type LocalePreference = "system" | AppLocale;

export const THEME_PREFERENCES: readonly ThemePreference[] = ["system", "light", "dark"];

/** State of {@link usePreferencesStore}. */
interface PreferencesStore {
  theme: WritableComputedRef<ThemePreference>;
  localePreference: WritableComputedRef<LocalePreference>;
  /** Locale shown: the chosen one, or the best match for the browser. */
  locale: ComputedRef<AppLocale>;
}

/**
 * Holds the theme and the language of this device, both kept in the browser storage.
 *
 * The theme shares the color mode that Nuxt UI applies to the page (the `dark` class of `<html>`), so the two never
 * disagree.
 */
export const usePreferencesStore = defineStore("preferences", function preferencesStore(): PreferencesStore {
  const colorMode = useColorMode({ modes: { dark: "dark", light: "" } });
  const storedLocale = useLocalStorage<string>(LOCALE_STORAGE_KEY, "system");
  const browserLanguages = usePreferredLanguages();

  const theme = computed<ThemePreference>({
    get: () => (colorMode.store.value === "auto" ? "system" : colorMode.store.value),
    set: (value) => {
      colorMode.store.value = value === "system" ? "auto" : value;
    },
  });

  /** A stored value that is not a known locale, written by another version, counts as no choice. */
  const localePreference = computed<LocalePreference>({
    get: () => (isAppLocale(storedLocale.value) ? storedLocale.value : "system"),
    set: (value) => {
      storedLocale.value = value;
    },
  });

  const locale = computed<AppLocale>(() =>
    localePreference.value === "system" ? matchLocale(browserLanguages.value) : localePreference.value,
  );

  return { theme, localePreference, locale };
});

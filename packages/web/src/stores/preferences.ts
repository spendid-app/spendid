import { useColorMode, useLocalStorage, usePreferredLanguages } from "@vueuse/core";
import { defineStore } from "pinia";
import { computed, type ComputedRef, type Ref, type WritableComputedRef } from "vue";
import { LOCALE_STORAGE_KEY, type AppLocale } from "../config/i18n";
import { SHORTCUTS_STORAGE_KEY } from "../config/shortcuts";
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
  /** Locale that a choice of language shows. */
  localeOf: (choice: LocalePreference) => AppLocale;
  /** Whether the shortcuts of the keyboard work, and show. */
  shortcuts: Ref<boolean>;
}

/**
 * Holds the theme, the language and the use of the shortcuts on this device, kept in the browser storage.
 *
 * The theme is the color mode of the page, the `dark` class of `<html>` that Nuxt UI styles. A change of theme lets
 * transitions run: pausing them takes an inline style, which the content security policy of the server blocks.
 */
export const usePreferencesStore = defineStore("preferences", function preferencesStore(): PreferencesStore {
  const colorMode = useColorMode({ modes: { dark: "dark", light: "" }, disableTransition: false });
  const storedLocale = useLocalStorage<string>(LOCALE_STORAGE_KEY, "system");
  const browserLanguages = usePreferredLanguages();
  const shortcuts = useLocalStorage(SHORTCUTS_STORAGE_KEY, true);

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

  function localeOf(choice: LocalePreference): AppLocale {
    return choice === "system" ? matchLocale(browserLanguages.value) : choice;
  }

  const locale = computed<AppLocale>(() => localeOf(localePreference.value));

  return { theme, localePreference, locale, localeOf, shortcuts };
});

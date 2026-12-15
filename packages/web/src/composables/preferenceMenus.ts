import type { DropdownMenuItem } from "@nuxt/ui";
import { computed, type ComputedRef } from "vue";
import { useI18n } from "vue-i18n";
import { APP_LOCALES } from "../config/i18n";
import { localeAutonym } from "../i18n";
import {
  THEME_PREFERENCES,
  usePreferencesStore,
  type LocalePreference,
  type ThemePreference,
} from "../stores/preferences";

/** Items of the menus that choose the theme and the language of this device. */
interface PreferenceMenus {
  themeItems: ComputedRef<DropdownMenuItem[]>;
  languageItems: ComputedRef<DropdownMenuItem[]>;
}

/** The choices of theme and language, each checked when it is the current one, for the account menu and the footer. */
export function usePreferenceMenus(): PreferenceMenus {
  const { t } = useI18n();
  const preferences = usePreferencesStore();

  function themeItem(theme: ThemePreference): DropdownMenuItem {
    return {
      type: "checkbox",
      label: t(`nav.themes.${theme}`),
      checked: preferences.theme === theme,
      onUpdateChecked: (): void => {
        preferences.theme = theme;
      },
    };
  }

  function languageItem(choice: LocalePreference): DropdownMenuItem {
    return {
      type: "checkbox",
      label: choice === "system" ? t("nav.browserLanguage") : localeAutonym(choice),
      lang: choice === "system" ? undefined : choice,
      checked: preferences.localePreference === choice,
      onUpdateChecked: (): void => {
        preferences.localePreference = choice;
      },
    };
  }

  return {
    themeItems: computed(() => THEME_PREFERENCES.map(themeItem)),
    languageItems: computed(() => [languageItem("system"), ...APP_LOCALES.map(languageItem)]),
  };
}

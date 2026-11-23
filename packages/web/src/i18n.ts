import { createI18n, type I18n } from "vue-i18n";
import { SOURCE_LOCALE } from "./config/i18n";
import enUS from "./locales/en-US.json";

/** Shape of the messages, taken from the source locale. */
type MessageSchema = typeof enUS;

/** Messages of every locale shipped with the application. */
type AppMessages = Record<typeof SOURCE_LOCALE, MessageSchema>;

/** Empty format map: the skeleton declares no date-time or number format yet. */
type NoFormats = Record<string, never>;

/** vue-i18n instance of the application, in Composition API mode. */
export type AppI18n = I18n<AppMessages, NoFormats, NoFormats, typeof SOURCE_LOCALE, false>;

/**
 * Creates the i18n plugin, with the source locale as the active and fallback locale.
 *
 * @returns The vue-i18n instance, in Composition API mode.
 */
export function createAppI18n(): AppI18n {
  const messages: AppMessages = { [SOURCE_LOCALE]: enUS };

  return createI18n({
    legacy: false,
    locale: SOURCE_LOCALE,
    fallbackLocale: SOURCE_LOCALE,
    messages,
  });
}

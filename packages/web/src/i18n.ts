import { createI18n, type I18n, type PluralizationRule } from "vue-i18n";
import { APP_LOCALES, SOURCE_LOCALE, type AppLocale } from "./config/i18n";
import enUS from "./locales/en-US.json";
import frFR from "./locales/fr-FR.json";

type MessageSchema = typeof enUS;

/** A tree of messages in which any key, at any depth, may be missing. */
type PartialMessages<T> = { [K in keyof T]?: T[K] extends string ? string : PartialMessages<T[K]> };

/** Messages of every locale; a translation may miss keys, which fall back to the source locale. */
type AppMessages = Record<AppLocale, PartialMessages<MessageSchema>>;

/** Empty format map: the application declares no date-time or number format yet. */
type NoFormats = Record<string, never>;

/** Translates a message key of the source locale, with its parameters. */
export type Translate = (key: string, named?: Record<string, unknown>) => string;

/** vue-i18n instance of the application, in Composition API mode. */
export type AppI18n = I18n<AppMessages, NoFormats, NoFormats, AppLocale, false>;

/** Smallest count that takes the plural in French: 0 and 1 are singular, unlike in English. */
const FRENCH_PLURAL_START = 2;

/** Number of forms of a message without a form of its own for zero. */
const SINGULAR_AND_PLURAL = 2;

/**
 * Picks the form of a French message, among `singular | plural` or `none | singular | plural`.
 *
 * vue-i18n follows the English rule by default, which gives "0 dépenses" for "0 dépense".
 */
const frenchForm: PluralizationRule = (count, formCount) => {
  const plural = count >= FRENCH_PLURAL_START ? 1 : 0;

  if (formCount <= SINGULAR_AND_PLURAL) {
    return plural;
  }

  return count === 0 ? 0 : plural + 1;
};

/**
 * Creates the i18n plugin, with the source locale as the active and fallback locale.
 *
 * The active locale then follows the language preference, applied by the root component.
 *
 * @returns The vue-i18n instance, in Composition API mode.
 */
export function createAppI18n(): AppI18n {
  const messages: AppMessages = { "en-US": enUS, "fr-FR": frFR };

  return createI18n({
    legacy: false,
    locale: SOURCE_LOCALE,
    fallbackLocale: SOURCE_LOCALE,
    messages,
    pluralRules: { "fr-FR": frenchForm },
  });
}

/** Tells whether a string names a locale the application ships messages for. */
export function isAppLocale(value: string): value is AppLocale {
  return APP_LOCALES.some((locale) => locale === value);
}

function languageOf(tag: string): string | undefined {
  try {
    return new Intl.Locale(tag).language;
  } catch {
    return undefined;
  }
}

/**
 * Picks the locale of the application that best serves the languages of the browser.
 *
 * Each language is tried in the order of preference: first an exact match (`fr-FR`), then a locale of the same
 * language (`fr-CA` gives `fr-FR`); a language the application does not ship is skipped.
 *
 * @param languages - The languages of the browser, most preferred first (`navigator.languages`).
 * @returns The matching locale, or the source locale when none matches.
 */
export function matchLocale(languages: readonly string[]): AppLocale {
  for (const language of languages) {
    const exact = APP_LOCALES.find((locale) => locale.toLowerCase() === language.toLowerCase());

    if (exact !== undefined) {
      return exact;
    }

    const sameLanguage = APP_LOCALES.find((locale) => languageOf(locale) === languageOf(language));

    if (sameLanguage !== undefined) {
      return sameLanguage;
    }
  }

  return SOURCE_LOCALE;
}

/**
 * Name of a locale in its own language, capitalized as the start of a label ("English", "Français").
 *
 * @param locale - The locale to name.
 */
export function localeAutonym(locale: AppLocale): string {
  const language = languageOf(locale) ?? locale;
  const name = new Intl.DisplayNames([locale], { type: "language" }).of(language) ?? locale;

  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
}

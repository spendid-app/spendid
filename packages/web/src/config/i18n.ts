/** Locale whose messages are written by hand; the others are translated from it. */
export const SOURCE_LOCALE = "en-US";

/** Locales the application ships messages for, the source locale first. */
export const APP_LOCALES = [SOURCE_LOCALE, "fr-FR"] as const;

/** A locale the application ships messages for. */
export type AppLocale = (typeof APP_LOCALES)[number];

/** Key of the browser storage that keeps the language chosen on this device. */
export const LOCALE_STORAGE_KEY = "spendid-locale";

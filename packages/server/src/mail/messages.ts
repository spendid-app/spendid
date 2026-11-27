import enUS from "./locales/en-US.json";

/** Locale of the e-mail texts that is always complete, and that a missing text falls back to. */
export const SOURCE_LOCALE = "en-US";

/** E-mails the server sends. */
export type EmailKind = keyof typeof enUS;

type EmailTexts = {
  readonly subject: string;
  /** Plain text with `{name}` and `{url}` placeholders. */
  readonly body: string;
};

type LocaleTexts = Readonly<Record<EmailKind, EmailTexts>>;

/** Translations other than English, each optional, as is each of their texts. */
type Translations = Readonly<Record<string, Partial<Record<EmailKind, Partial<EmailTexts>>>>>;

const SOURCE_TEXTS: LocaleTexts = enUS;

const TRANSLATIONS: Translations = {};

const PLACEHOLDER = /\{(?<name>name|url)\}/g;

/** Values that replace the placeholders of an e-mail. */
export type EmailParameters = {
  /** Display name of the recipient. */
  readonly name: string;
  /** Link the recipient opens. */
  readonly url: string;
};

/** Subject and plain-text body of an e-mail, in the language of its recipient. */
export type ComposedEmail = {
  readonly subject: string;
  readonly text: string;
};

function fillPlaceholders(text: string, parameters: EmailParameters): string {
  return text.replaceAll(PLACEHOLDER, function replacePlaceholder(_match, name: keyof EmailParameters): string {
    return parameters[name];
  });
}

/**
 * Writes an e-mail in the locale of its recipient.
 *
 * A text missing from the locale, or a locale without translations, falls back to English.
 *
 * @param kind - E-mail to write.
 * @param locale - BCP 47 tag of the recipient's language, such as `fr-FR`.
 * @param parameters - Values of the placeholders.
 * @returns The subject and the plain-text body.
 */
export function composeEmail(kind: EmailKind, locale: string, parameters: EmailParameters): ComposedEmail {
  const translated = TRANSLATIONS[locale]?.[kind];
  const source = SOURCE_TEXTS[kind];

  return {
    subject: fillPlaceholders(translated?.subject ?? source.subject, parameters),
    text: fillPlaceholders(translated?.body ?? source.body, parameters),
  };
}

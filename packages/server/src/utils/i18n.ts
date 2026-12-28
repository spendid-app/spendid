import enUS from "../locales/en-US.json";
import frFR from "../locales/fr-FR.json";

/** Locale whose texts are always complete, and that a missing text falls back to. */
export const SOURCE_LOCALE = "en-US";

type MessageTree = { readonly [key: string]: string | MessageTree };

/** Dotted path of every text of a tree, such as `emails.verification.subject`. */
type MessagePath<Tree> = {
  [Key in keyof Tree & string]: Tree[Key] extends string ? Key : `${Key}.${MessagePath<Tree[Key]>}`;
}[keyof Tree & string];

/** Key of a text of the server, a dotted path in `src/locales/en-US.json`. */
export type MessageKey = MessagePath<typeof enUS>;

/** Values of the `{name}` placeholders of a text. */
export type MessageParameters = Readonly<Record<string, string>>;

/** Texts of each locale; a locale other than English may leave any text out. */
const LOCALES: Readonly<Record<string, MessageTree>> = { [SOURCE_LOCALE]: enUS, "fr-FR": frFR };

/** BCP 47 tags of the locales the server has texts for, the source locale first. */
export const SERVER_LOCALES: readonly string[] = Object.keys(LOCALES);

const PLACEHOLDER = /\{(?<name>\w+)\}/g;

function flatten(tree: MessageTree, prefix = ""): Map<string, string> {
  const texts = new Map<string, string>();

  for (const [key, value] of Object.entries(tree)) {
    const path = `${prefix}${key}`;
    const entries = typeof value === "string" ? [[path, value] as const] : flatten(value, `${path}.`);

    for (const [entryPath, text] of entries) {
      texts.set(entryPath, text);
    }
  }

  return texts;
}

const TEXTS: ReadonlyMap<string, ReadonlyMap<string, string>> = new Map(
  Object.entries(LOCALES).map(([locale, tree]) => [locale, flatten(tree)]),
);

function fillPlaceholders(text: string, parameters: MessageParameters): string {
  return text.replaceAll(PLACEHOLDER, function replacePlaceholder(placeholder: string, name: string): string {
    return parameters[name] ?? placeholder;
  });
}

/**
 * Translates a text of the server into a locale.
 *
 * A locale without translations, or a text it leaves out, falls back to English. A placeholder without a value stays
 * as it is, and a value is never read for placeholders in its turn.
 *
 * @param locale - BCP 47 tag of the reader's language, such as `en-US`.
 * @param parameters - Values of its `{name}` placeholders.
 */
export function translate(locale: string, key: MessageKey, parameters: MessageParameters = {}): string {
  const text = TEXTS.get(locale)?.get(key) ?? TEXTS.get(SOURCE_LOCALE)?.get(key) ?? key;

  return fillPlaceholders(text, parameters);
}

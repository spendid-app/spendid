import { describe, expect, test } from "vitest";
import { SOURCE_LOCALE } from "../../config/i18n";

interface MessageTree {
  [key: string]: string | MessageTree;
}

type LocaleFiles = Record<string, MessageTree>;

const LOCALE_FILES: LocaleFiles = import.meta.glob<MessageTree>("../../locales/*.json", {
  eager: true,
  import: "default",
});

const SOURCE_FILE = `../../locales/${SOURCE_LOCALE}.json`;

function flattenKeys(tree: MessageTree, prefix: string = ""): string[] {
  return Object.entries(tree).flatMap(([key, value]): string[] => {
    const path = prefix === "" ? key : `${prefix}.${key}`;

    return typeof value === "string" ? [path] : flattenKeys(value, path);
  });
}

/** Keys of a translation that the source locale does not define, so no text of the application can use them. */
function orphanKeys(source: MessageTree, translation: MessageTree): string[] {
  const sourceKeys = new Set(flattenKeys(source));

  return flattenKeys(translation).filter((key) => !sourceKeys.has(key));
}

function readLocale(file: string): MessageTree {
  const messages = LOCALE_FILES[file];

  if (messages === undefined) {
    throw new Error(`The locale file ${file} does not exist.`);
  }

  return messages;
}

const TRANSLATION_FILES: string[] = Object.keys(LOCALE_FILES).filter((file) => file !== SOURCE_FILE);

describe("locales", () => {
  test.each(TRANSLATION_FILES)("%s defines no key that the source locale lacks", (file) => {
    expect(orphanKeys(readLocale(SOURCE_FILE), readLocale(file))).toEqual([]);
  });
});

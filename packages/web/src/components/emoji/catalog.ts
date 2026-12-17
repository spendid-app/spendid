import { deburr } from "es-toolkit";
import type { AppLocale } from "../../config/i18n";
import { isSingleEmoji } from "./singleEmoji";

/** Categories of the emojis, in the order of their tabs. */
export const EMOJI_CATEGORIES = [
  "smileys",
  "people",
  "nature",
  "food",
  "travel",
  "activities",
  "objects",
  "symbols",
  "flags",
] as const;

/** A category of emojis. */
export type EmojiCategory = (typeof EMOJI_CATEGORIES)[number];

/**
 * Category of each group of the emoji data.
 *
 * Group 2 has none: it holds the skin tones and the hair styles, which are parts of other emojis.
 */
const CATEGORY_OF_GROUP: Partial<Record<number, EmojiCategory>> = {
  0: "smileys",
  1: "people",
  3: "nature",
  4: "food",
  5: "travel",
  6: "activities",
  7: "objects",
  8: "symbols",
  9: "flags",
};

/** An emoji of the data, with the fields that the catalog reads. */
interface EmojiEntry {
  readonly unicode: string;
  readonly label: string;
  readonly group?: number;
  readonly order?: number;
  readonly tags?: readonly string[];
}

/** An emoji that can be picked, named in one language. */
export interface Emoji {
  readonly character: string;
  readonly label: string;
  readonly category: EmojiCategory;
  /** Name and keywords, as a search compares them. */
  readonly searchText: string;
}

/** The module that holds the data of a language. */
interface EmojiSource {
  readonly default: readonly EmojiEntry[];
}

/** The data of each language. Each one is a chunk of its own, downloaded when it is first asked for. */
const SOURCES: Record<AppLocale, () => Promise<EmojiSource>> = {
  "en-US": () => import("emojibase-data/en/compact.json"),
  "fr-FR": () => import("emojibase-data/fr/compact.json"),
};

/** A text as a search compares it: without case, accents or ligatures. */
function searchKey(text: string): string {
  return deburr(text.normalize("NFKD").replaceAll(/\p{M}/gu, "").toLowerCase());
}

function toEmojis(entries: readonly EmojiEntry[]): Emoji[] {
  return entries
    .toSorted((first, second) => (first.order ?? 0) - (second.order ?? 0))
    .flatMap((entry) => {
      const category = entry.group === undefined ? undefined : CATEGORY_OF_GROUP[entry.group];

      /* The data is ahead of some browsers, which would draw a newer emoji as an empty box and refuse it. */
      if (category === undefined || !isSingleEmoji(entry.unicode)) {
        return [];
      }

      const searchText = searchKey([entry.label, ...(entry.tags ?? [])].join(" "));

      return [{ character: entry.unicode, label: entry.label, category, searchText }];
    });
}

const loaded = new Map<AppLocale, Promise<readonly Emoji[]>>();

async function readEmojis(locale: AppLocale): Promise<readonly Emoji[]> {
  try {
    const { default: entries } = await SOURCES[locale]();

    return toEmojis(entries);
  } catch (error) {
    loaded.delete(locale);
    throw error;
  }
}

/** Reads the emojis that can be picked, in their usual order, named in a language. A language is read once. */
export async function loadEmojis(locale: AppLocale): Promise<readonly Emoji[]> {
  const emojis = loaded.get(locale) ?? readEmojis(locale);
  loaded.set(locale, emojis);

  return await emojis;
}

/** The emojis whose name or keywords contain every word of a query. */
export function searchEmojis(emojis: readonly Emoji[], query: string): Emoji[] {
  const words = searchKey(query).split(/\s+/u);

  return emojis.filter(({ searchText }) => words.every((word) => searchText.includes(word)));
}

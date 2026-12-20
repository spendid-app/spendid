import { describe, expect, test } from "vitest";
import { EMOJI_CATEGORIES, loadEmojis, searchEmojis } from "../../components/emoji/catalog";
import { groupCreationSchema } from "../../components/group/schemas";
import { APP_LOCALES, type AppLocale } from "../../config/i18n";

async function found(locale: AppLocale, query: string): Promise<string[]> {
  return searchEmojis(await loadEmojis(locale), query).map(({ character }) => character);
}

describe("the emoji catalog", () => {
  test.each(APP_LOCALES)("fills every category in %s", async (locale) => {
    const emojis = await loadEmojis(locale);

    expect(new Set(emojis.map(({ category }) => category))).toEqual(new Set(EMOJI_CATEGORIES));
  });

  test("offers only emojis that the icon of a group accepts", async () => {
    const { icon } = groupCreationSchema((key) => key, { maxParticipants: 1 }).shape;
    const refused = (await loadEmojis("en-US")).filter(({ character }) => !icon.safeParse(character).success);

    expect(refused).toEqual([]);
  });

  test("searches in the language it is read in", async () => {
    expect(await found("en-US", "pizza")).toContain("🍕");
    expect(await found("fr-FR", "avion")).toContain("✈️");
    expect(await found("en-US", "avion")).not.toContain("✈️");
  });

  test.each(["coeur rouge", "CŒUR Rouge", "rouge coeur"])(
    "ignores case, ligatures and word order: %s",
    async (query) => {
      expect(await found("fr-FR", query)).toContain("❤️");
    },
  );

  test("ignores accents", async () => {
    expect(await found("fr-FR", "cafe")).toEqual(await found("fr-FR", "café"));
    expect(await found("fr-FR", "cafe")).toContain("☕");
  });

  test("reads a letter whose accent is part of it as its plain letter", async () => {
    expect(await found("fr-FR", "cœur røuge")).toContain("❤️");
  });

  test("finds nothing for a word that no emoji has", async () => {
    expect(await found("en-US", "xqzwv")).toEqual([]);
  });
});

import { describe, expect, test } from "vitest";
import { createAppI18n } from "../../i18n";

const FRENCH = {
  test: {
    two: "{count, plural, one {# dépense} other {# dépenses}}",
    three: "{count, plural, =0 {Aucune dépense} one {# dépense} other {# dépenses}}",
  },
};
const ENGLISH = { test: { onlyEnglish: "{count, plural, one {# expense} other {# expenses}}" } };

describe("the plurals in French", () => {
  const { global } = createAppI18n();

  global.mergeLocaleMessage("fr-FR", FRENCH);
  global.mergeLocaleMessage("en-US", ENGLISH);
  global.locale.value = "fr-FR";

  test.each([
    [0, "0 dépense", "Aucune dépense"],
    [1, "1 dépense", "1 dépense"],
    [2, "2 dépenses", "2 dépenses"],
  ])("%d takes the branch of French", (count, two, three) => {
    expect(global.t("test.two", count)).toBe(two);
    expect(global.t("test.three", count)).toBe(three);
  });

  test("a text that falls back to English keeps the branches of English", () => {
    expect(global.t("test.onlyEnglish", 0)).toBe("0 expenses");
  });
});

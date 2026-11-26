import { describe, expect, test } from "vitest";
import enUS from "../locales/en-US.json";
import frFR from "../locales/fr-FR.json";

interface MessageTree {
  [key: string]: string | MessageTree;
}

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

const SOURCE: MessageTree = {
  home: {
    title: "spendid",
    tagline: "Share expenses with your groups.",
  },
};

describe("orphanKeys", () => {
  test("accepts a translation that misses keys of the source, which fall back to it", () => {
    expect(orphanKeys(SOURCE, { home: { tagline: "Partagez vos dépenses avec vos groupes." } })).toEqual([]);
  });

  test("accepts an empty translation", () => {
    expect(orphanKeys(SOURCE, {})).toEqual([]);
  });

  test("reports a key that the source does not define", () => {
    const translation: MessageTree = {
      home: {
        title: "spendid",
        subtitle: "Sous-titre",
      },
    };

    expect(orphanKeys(SOURCE, translation)).toEqual(["home.subtitle"]);
  });

  test("reports a key nested under a text of the source", () => {
    expect(orphanKeys(SOURCE, { home: { title: { short: "spendid" } } })).toEqual(["home.title.short"]);
  });
});

describe("locales", () => {
  test("define no key that the source locale lacks", () => {
    expect(orphanKeys(enUS, frFR)).toEqual([]);
  });
});

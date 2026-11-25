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

describe("locales", () => {
  test("define the same keys in every locale", () => {
    expect(flattenKeys(frFR).toSorted()).toEqual(flattenKeys(enUS).toSorted());
  });
});

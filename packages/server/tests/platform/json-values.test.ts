import { describe, expect, test } from "bun:test";
import { countJsonValues } from "../../src/utils/json-values";

describe("countJsonValues", () => {
  test.each([
    ["a text", '"a"', 1],
    ["a list", "[1, 2, 3]", 4],
    ["nested lists and objects", '{"a": [1, {"b": null}], "c": true}', 6],
    ["the punctuation of a text", '["a, [b], {c}", "\\"d\\", e\\\\", 1]', 4],
  ])("counts the values of %s", (_case, text, count) => {
    expect(countJsonValues(text)).toBe(count);
  });

  test("stops at the maximum", () => {
    expect(countJsonValues("[1, 2, 3, 4, 5]", 3)).toBe(3);
  });
});

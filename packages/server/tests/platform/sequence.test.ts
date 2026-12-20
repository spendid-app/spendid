import { describe, expect, test } from "bun:test";
import { chunksOf } from "../../src/utils/sequence";

describe("chunksOf", () => {
  test("cuts items into chunks of the size at most, in their order", () => {
    expect(chunksOf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunksOf([1, 2], 2)).toEqual([[1, 2]]);
  });

  test("answers no chunk for no item", () => {
    expect(chunksOf([], 2)).toEqual([]);
  });
});

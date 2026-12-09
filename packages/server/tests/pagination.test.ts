import { describe, expect, test } from "bun:test";
import { cutPage } from "../src/utils/pagination";

describe("cutPage", () => {
  test("keeps every row and reports no more when the extra row is missing", () => {
    expect(cutPage([1, 2], 2)).toEqual({
      items: [1, 2],
      hasMore: false,
    });
  });

  test("drops the extra row and reports more", () => {
    expect(cutPage([1, 2, 3], 2)).toEqual({
      items: [1, 2],
      hasMore: true,
    });
  });

  test("returns an empty page for no row", () => {
    expect(cutPage([], 2)).toEqual({
      items: [],
      hasMore: false,
    });
  });
});

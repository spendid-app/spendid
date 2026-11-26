import { describe, expect, test } from "bun:test";
import {
  BASIS_POINTS_BOUNDS,
  MAX_AMOUNT_MINOR,
  PERCENTAGES_TOTAL_BASIS_POINTS,
  SHARE_WEIGHT_BOUNDS,
  SPLIT_METHODS,
} from "../src";
import boundsFile from "../../fixtures/bounds.json" with { type: "json" };

describe("the constants follow packages/fixtures/bounds.json", () => {
  test("MAX_AMOUNT_MINOR is the largest amount", () => {
    expect(MAX_AMOUNT_MINOR).toBe(boundsFile.maxAmountMinor);
  });

  test("SHARE_WEIGHT_BOUNDS are the bounds of a share weight", () => {
    expect(SHARE_WEIGHT_BOUNDS).toEqual(boundsFile.shareWeight);
  });

  test("BASIS_POINTS_BOUNDS are the bounds of a percentage", () => {
    expect(BASIS_POINTS_BOUNDS).toEqual(boundsFile.basisPoints);
  });

  test("PERCENTAGES_TOTAL_BASIS_POINTS is the total of a percentages split", () => {
    expect(PERCENTAGES_TOTAL_BASIS_POINTS).toBe(boundsFile.percentagesTotalBasisPoints);
  });

  test("SPLIT_METHODS are the split methods, in the same order", () => {
    expect<string[]>([...SPLIT_METHODS]).toEqual(boundsFile.splitMethods);
  });
});

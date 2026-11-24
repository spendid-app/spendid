import { describe, expect, test } from "bun:test";

import { compareOrdered } from "../src/compare";
import type { Comparison } from "../src/index";

/** Two values and the expected result of comparing them. */
type ComparisonCase<T> = readonly [a: T, b: T, expected: Comparison];

const INTEGER_CASES: readonly ComparisonCase<bigint>[] = [
  [1n, 2n, -1],
  [2n, 1n, 1],
  [2n, 2n, 0],
  [-3n, -2n, -1],
  [2n ** 70n, 2n ** 70n + 1n, -1],
];

const STRING_CASES: readonly ComparisonCase<string>[] = [
  ["a", "b", -1],
  ["b", "a", 1],
  ["a", "a", 0],
  ["a", "ab", -1],
  ["9", "a", -1],
];

describe("compareOrdered", () => {
  test.each(INTEGER_CASES)("compares the integers %p and %p as %p", (a, b, expected) => {
    expect(compareOrdered(a, b)).toBe(expected);
  });

  test.each(STRING_CASES)("compares the strings %p and %p as %p", (a, b, expected) => {
    expect(compareOrdered(a, b)).toBe(expected);
  });
});

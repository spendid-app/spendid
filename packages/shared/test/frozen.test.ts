import { describe, expect, test } from "bun:test";

import { BASIS_POINTS_BOUNDS, SHARE_WEIGHT_BOUNDS, SPLIT_METHODS } from "../src";

describe("constants read by core", () => {
  test.each([
    ["SHARE_WEIGHT_BOUNDS", SHARE_WEIGHT_BOUNDS],
    ["BASIS_POINTS_BOUNDS", BASIS_POINTS_BOUNDS],
    ["SPLIT_METHODS", SPLIT_METHODS],
  ] as const)("%s is frozen", (_name, value) => {
    expect(Object.isFrozen(value)).toBe(true);
  });

  test("a bound cannot be changed", () => {
    const bounds = SHARE_WEIGHT_BOUNDS as { min: number };

    expect(() => {
      bounds.min = 0;
    }).toThrow(TypeError);
    expect(SHARE_WEIGHT_BOUNDS.min).toBe(1);
  });
});

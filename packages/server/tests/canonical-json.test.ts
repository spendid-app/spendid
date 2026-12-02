import { describe, expect, test } from "bun:test";
import { canonicalJson } from "../src/utils/canonical-json";

describe("canonicalJson", () => {
  test("writes the keys of every object in order, at every level", () => {
    expect(
      canonicalJson({
        type: "expense.upsert",
        expense: {
          title: "Dinner",
          amountMinor: 3000,
        },
        mutationId: "0190a5c0-0000-7000-8000-000000000001",
      }),
    ).toBe(
      '{"expense":{"amountMinor":3000,"title":"Dinner"},"mutationId":"0190a5c0-0000-7000-8000-000000000001",' +
        '"type":"expense.upsert"}',
    );
  });

  test("gives the same text for the same value whatever the order of its keys", () => {
    expect(
      canonicalJson({
        b: [
          1,
          {
            y: true,
            x: null,
          },
        ],
        a: "é",
      }),
    ).toBe(
      canonicalJson({
        a: "é",
        b: [
          1,
          {
            x: null,
            y: true,
          },
        ],
      }),
    );
  });

  test("keeps the order of arrays and leaves out the keys without a value", () => {
    expect(
      canonicalJson({
        shares: ["b", "a"],
        description: undefined,
      }),
    ).toBe('{"shares":["b","a"]}');
  });

  test("writes a lone value as JSON does", () => {
    expect([canonicalJson("text"), canonicalJson(42), canonicalJson(null), canonicalJson(false)]).toEqual([
      '"text"',
      "42",
      "null",
      "false",
    ]);
  });
});

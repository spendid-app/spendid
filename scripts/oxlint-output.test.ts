import { describe, expect, test } from "bun:test";

import { parseOxlintOutput } from "./oxlint-output";

const DIAGNOSTIC = {
  code: "eslint(no-debugger)",
  filename: "scratch.ts",
  labels: [{ span: { line: 3 } }],
};

describe("parseOxlintOutput", () => {
  test("reads the diagnostics", () => {
    const output = parseOxlintOutput(JSON.stringify({ diagnostics: [DIAGNOSTIC] }));

    expect(output.diagnostics).toEqual([DIAGNOSTIC]);
  });

  test("accepts a run without diagnostic", () => {
    expect(parseOxlintOutput(JSON.stringify({ diagnostics: [] })).diagnostics).toEqual([]);
  });

  test.each([
    ["a list", []],
    ["no diagnostics", {}],
    [
      "a diagnostic without code",
      {
        diagnostics: [
          {
            ...DIAGNOSTIC,
            code: 1,
          },
        ],
      },
    ],
    [
      "a diagnostic without filename",
      {
        diagnostics: [
          {
            code: DIAGNOSTIC.code,
            labels: [],
          },
        ],
      },
    ],
    [
      "a label without line",
      {
        diagnostics: [
          {
            ...DIAGNOSTIC,
            labels: [{ span: {} }],
          },
        ],
      },
    ],
  ])("refuses %s", (_name, output) => {
    expect(() => parseOxlintOutput(JSON.stringify(output))).toThrow("does not hold a list of diagnostics");
  });
});

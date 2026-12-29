import { describe, expect, test } from "bun:test";
import { csvCell, csvDocument } from "../../src/utils/csv";

/** Seed of the random documents, so that a failure replays the same way. */
const SEED = 20_261_203;

/** Random documents the property checks. */
const DOCUMENTS = 500;

/** Characters of the random cells: those that start a formula, the separators of every locale, quotes and text. */
const CELL_ALPHABET: readonly string[] = ["=", "+", "-", "@", "\t", "\r", "\n", ";", ",", '"', "'", " ", "a", "1", "("];

/** Longest random cell, in characters. */
const MAX_CELL_LENGTH = 8;

/** Spaces of the long run: enough for a cost that grows with its square to take seconds. */
const LONG_RUN_LENGTH = 50_000;

/** Longest time that a cell with the long run may take, far above a linear cost on a loaded machine. */
const LONG_RUN_DEADLINE_MS = 1000;

/**
 * Start of a piece that a spreadsheet would read as a formula.
 *
 * Spaces it may trim come first, then a quote that opens a field, then a character that starts a formula.
 */
const FORMULA_PIECE = /^ *"? *[=+\-@\t]/;

/** Draws numbers in [0, 1) from a seed, the same ones on every run (mulberry32). */
function seededRandom(seed: number): () => number {
  let state = seed;

  return function next(): number {
    state = (state + 0x6d_2b_79_f5) | 0;

    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);

    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

function randomInteger(draw: () => number, below: number): number {
  return Math.floor(draw() * below);
}

function randomCell(draw: () => number): string {
  return Array.from(
    { length: randomInteger(draw, MAX_CELL_LENGTH + 1) },
    () => CELL_ALPHABET[randomInteger(draw, CELL_ALPHABET.length)],
  ).join("");
}

function randomRows(draw: () => number): string[][] {
  return Array.from({ length: 1 + randomInteger(draw, 3) }, () =>
    Array.from({ length: 1 + randomInteger(draw, 4) }, () => randomCell(draw)),
  );
}

/** Splits a document as a spreadsheet may, on the separators it reads whatever the quotes. */
function piecesOf(document: string, separators: RegExp): string[] {
  return document.replace(/^﻿/, "").split(separators);
}

describe("CSV cells", () => {
  test.each(["=1+2", "+33 6 12", "-2", "@SUM(A1)"])("prefixes %p with an apostrophe", (value) => {
    expect(csvCell(value)).toBe(`'${value}`);
  });

  test("prefixes a cell that starts with a tab or a carriage return, and quotes it", () => {
    expect(csvCell("\t=1+2")).toBe(`"'\t'=1+2"`);
    expect(csvCell("\r=1+2")).toBe(`"'\r'=1+2"`);
  });

  test.each([
    ["x;=1+1;", "x;'=1+1;"],
    ["x\n=1+1;", `"x\n'=1+1;"`],
    ['x;"=1+1', `"x;'""=1+1"`],
    ["x;;=1", "x;;'=1"],
    ["x; =1", "x; '=1"],
    ["x;\t=1", `"x;'\t'=1"`],
    ["x\t=1+1", `"x\t'=1+1"`],
    ["x\t =1", `"x\t '=1"`],
    ['x\t"=1', `"x\t'""=1"`],
    ["x\r\n@A1", `"x\r\n'@A1"`],
  ])("prefixes a formula that follows a semicolon, a tab or a line break inside %p", (value, cell) => {
    expect(csvCell(value)).toBe(cell);
  });

  test("leaves a semicolon or a line break followed by text as it is", () => {
    expect(["a;b", "x; y", "5;3"].map(csvCell)).toEqual(["a;b", "x; y", "5;3"]);
  });

  test("leaves a cell that holds such a character further on as it is", () => {
    expect(["a=b", "5-3", "x+y", "me@example.org", "12.50"].map(csvCell)).toEqual([
      "a=b",
      "5-3",
      "x+y",
      "me@example.org",
      "12.50",
    ]);
  });

  test("quotes a cell with the separator, a quote or a line break, its quotes doubled", () => {
    expect(csvCell('Pizza, "large"')).toBe('"Pizza, ""large"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
  });

  test.each(["x", ";"])("writes a long run of spaces after %p in a time that stays linear", (start) => {
    const value = `${start}${" ".repeat(LONG_RUN_LENGTH)}x`;
    const started = performance.now();
    const cell = csvCell(value);

    expect(performance.now() - started).toBeLessThan(LONG_RUN_DEADLINE_MS);
    expect(cell).toContain(value);
  });

  test("writes a UTF-8 file with a byte order mark and a CRLF after every row", () => {
    expect(
      csvDocument([
        ["Title", "Amount"],
        ["Café", "-1"],
      ]),
    ).toBe("﻿Title,Amount\r\nCafé,'-1\r\n");
  });

  test.each([
    ["semicolons and line breaks", /[;\r\n]/],
    ["semicolons, tabs and line breaks", /[;\t\r\n]/],
  ])("leaves no piece that starts like a formula when a document is split on %s", (_, separators) => {
    const draw = seededRandom(SEED);
    const offending = Array.from({ length: DOCUMENTS }, () => randomRows(draw))
      .flatMap((rows) => piecesOf(csvDocument(rows), separators))
      .filter((piece) => FORMULA_PIECE.test(piece));

    expect(offending).toEqual([]);
  });
});

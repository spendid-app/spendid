/**
 * First characters that make a spreadsheet read a cell as a formula, or that it skips before reading one.
 *
 * A tab or a carriage return at the start hides a formula from a reader of the file, while some spreadsheets still
 * run what follows them.
 */
const FORMULA_STARTS: readonly string[] = ["=", "+", "-", "@", "\t", "\r"];

/** Characters that make a cell need quotes: the separator, the quote itself and the line breaks. */
const QUOTED_CHARACTERS = /[",\r\n]/;

/** Line ending of a CSV file, as RFC 4180 writes it. */
const CSV_LINE_END = "\r\n";

/** Byte order mark that tells a spreadsheet that the file is UTF-8. */
const UTF8_BYTE_ORDER_MARK = "﻿";

/**
 * Writes one cell of a CSV file, so that a spreadsheet shows it as the text it holds.
 *
 * A cell that starts like a formula gets an apostrophe in front, which a spreadsheet reads as "text" and hides; a
 * cell that holds the separator, a quote or a line break is quoted, its quotes doubled.
 *
 * @param value - Text of the cell, as the user wrote it.
 * @returns The cell, ready to join with the separator.
 */
export function csvCell(value: string): string {
  const text = FORMULA_STARTS.some((start) => value.startsWith(start)) ? `'${value}` : value;

  return QUOTED_CHARACTERS.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * Writes a CSV file in UTF-8, with a byte order mark and a line ending after every row.
 *
 * @param rows - Rows of the file, the header first, each a list of texts.
 * @returns The content of the file.
 */
export function csvDocument(rows: readonly (readonly string[])[]): string {
  const lines = rows.map((cells) => `${cells.map(csvCell).join(",")}${CSV_LINE_END}`);

  return `${UTF8_BYTE_ORDER_MARK}${lines.join("")}`;
}

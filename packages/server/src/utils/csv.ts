/**
 * Places where a spreadsheet may start reading a formula, at which a cell gets an apostrophe.
 *
 * The start of the value comes first, then any semicolon or line break inside it: a spreadsheet whose list separator
 * is a semicolon (French or German, for example) splits a double-clicked file on them whatever the quotes, so each
 * starts a new cell, and a quote there opens a quoted field whose content it reads in turn. Spaces that a spreadsheet
 * may trim are skipped, so the apostrophe lands right before the character that starts the formula. A tab or a
 * carriage return hides a formula from a reader of the file, while some spreadsheets still run what follows them.
 */
const FORMULA_STARTS = /(?<=^ *)(?=[=+\-@\t\r])|(?<=[;\r\n] *)(?=[=+\-@\t\r"])/g;

/** Characters that make a cell need quotes: the separator, the quote itself and the line breaks. */
const QUOTED_CHARACTERS = /[",\r\n]/;

/** Line ending of a CSV file, as RFC 4180 writes it. */
const CSV_LINE_END = "\r\n";

/** Byte order mark that tells a spreadsheet that the file is UTF-8. */
const UTF8_BYTE_ORDER_MARK = "﻿";

/**
 * Writes one cell of a CSV file, so that a spreadsheet shows it as the text it holds.
 *
 * Every place where a formula could start, at the start of the cell or after a semicolon or a line break inside it,
 * gets an apostrophe, which a spreadsheet reads as "text" and hides at the start of a cell; a cell that holds the
 * separator, a quote or a line break is then quoted, its quotes doubled.
 *
 * @param value - Text of the cell, as the user wrote it.
 * @returns The cell, ready to join with the separator.
 */
export function csvCell(value: string): string {
  const text = value.replaceAll(FORMULA_STARTS, "'");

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

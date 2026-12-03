import { describe, expect, test } from "bun:test";
import { csvCell, csvDocument } from "../src/utils/csv";

describe("CSV cells", () => {
  test.each(["=1+2", "+33 6 12", "-2", "@SUM(A1)"])("prefixes %p with an apostrophe", (value) => {
    expect(csvCell(value)).toBe(`'${value}`);
  });

  test("prefixes a cell that starts with a tab or a carriage return, and quotes the one with a line break", () => {
    expect(csvCell("\t=1+2")).toBe("'\t=1+2");
    expect(csvCell("\r=1+2")).toBe(`"'\r=1+2"`);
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

  test("writes a UTF-8 file with a byte order mark and a CRLF after every row", () => {
    expect(
      csvDocument([
        ["Title", "Amount"],
        ["Café", "-1"],
      ]),
    ).toBe("﻿Title,Amount\r\nCafé,'-1\r\n");
  });
});

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  type AdrFile,
  type AdrTemplate,
  checkAdr,
  checkNumbering,
  findAdrProblems,
  main,
  readTemplate,
} from "./check-adrs";
import { ADR_DIRECTORY, ADR_TEMPLATE_FILE, REPO_ROOT } from "./config";

/** The template of the repository, which the tests use as the reference. */
const TEMPLATE_SOURCE = readFileSync(join(REPO_ROOT, ADR_DIRECTORY, ADR_TEMPLATE_FILE), "utf8");

/** Numbers of the ADRs that the tests consider existing. */
const NUMBERS: ReadonlySet<string> = new Set(["0001", "0002"]);

/**
 * Writes an ADR that follows the template, with the parts that a test changes.
 *
 * @param number - Number of the ADR, in the title.
 * @param status - Value of the status field.
 * @param sections - Second-level sections.
 * @returns The content of the ADR.
 */
function adr(number = "0002", status = "accepted", sections = ["Context", "Decision", "Consequences"]): string {
  return [
    `# ${number}. A decision`,
    "",
    `- Status: ${status}`,
    "- Date: 2026-11-23",
    "- Issue: #60",
    "",
    ...sections.flatMap((section) => [`## ${section}`, "", "Text.", ""]),
  ].join("\n");
}

/**
 * Checks one ADR named `0002-a-decision.md` against the template of the repository.
 *
 * @param source - Content of the ADR.
 * @returns The messages of the problems found.
 */
function messages(source: string): string[] {
  const file: AdrFile = {
    file: "0002-a-decision.md",
    source,
  };

  return checkAdr(file, readTemplate(TEMPLATE_SOURCE), NUMBERS).map((problem) => problem.message);
}

describe("readTemplate", () => {
  test("reads the fields and the sections of the template", () => {
    const expected: AdrTemplate = {
      fields: ["Status", "Date", "Issue"],
      sections: ["Context", "Decision", "Consequences"],
    };

    expect(readTemplate(TEMPLATE_SOURCE)).toEqual(expected);
  });
});

describe("checkAdr", () => {
  test("accepts an ADR that follows the template", () => {
    expect(messages(adr())).toEqual([]);
  });

  test("accepts a status superseded by an existing ADR", () => {
    expect(messages(adr("0002", "superseded by [0001](0001-first.md)"))).toEqual([]);
  });

  test("rejects a title whose number is not the number of the file", () => {
    expect(messages(adr("0003"))).toEqual(['The file must have one title of the form "# 0002. Title".']);
  });

  test("rejects an unknown status and a superseding ADR that does not exist", () => {
    expect(messages(adr("0002", "done"))).toHaveLength(1);
    expect(messages(adr("0002", "superseded by [0009](0009-missing.md)"))).toHaveLength(1);
    expect(messages(adr("0002", "superseded by [0001](0002-mismatch.md)"))).toHaveLength(1);
  });

  test("rejects a missing or reordered section", () => {
    expect(messages(adr("0002", "accepted", ["Context", "Decision"]))).toHaveLength(1);
    expect(messages(adr("0002", "accepted", ["Decision", "Context", "Consequences"]))).toHaveLength(1);
  });

  test("rejects a missing field and an invalid date or issue", () => {
    expect(messages(adr().replace("- Issue: #60\n", ""))).toHaveLength(1);
    expect(messages(adr().replace("2026-11-23", "2026-13-45"))).toHaveLength(1);
    expect(messages(adr().replace("#60", "60"))).toHaveLength(1);
  });

  test("rejects a file name that is not a number and a title in kebab-case", () => {
    const file: AdrFile = {
      file: "2-A_Decision.md",
      source: adr(),
    };

    expect(checkAdr(file, readTemplate(TEMPLATE_SOURCE), NUMBERS)).toHaveLength(1);
  });
});

describe("checkNumbering", () => {
  test("accepts numbers that follow each other from 0001", () => {
    expect(checkNumbering(["0001-a.md", "0002-b.md", "0003-c.md"])).toEqual([]);
  });

  test("rejects a number used twice", () => {
    expect(checkNumbering(["0001-a.md", "0002-b.md", "0002-c.md"])).toEqual([
      {
        file: "0002-c.md",
        message: "The number 0002 is already used by 0002-b.md.",
      },
    ]);
  });

  test("rejects a gap", () => {
    expect(checkNumbering(["0001-a.md", "0003-c.md"])).toEqual([
      {
        file: "0002",
        message: "The number 0002 is missing: numbers must follow each other.",
      },
    ]);
  });
});

describe("findAdrProblems", () => {
  test("combines the numbering and the content checks", () => {
    const adrs: AdrFile[] = [
      {
        file: "0001-first.md",
        source: adr("0001"),
      },
      {
        file: "0003-third.md",
        source: adr("0002"),
      },
    ];

    expect(findAdrProblems(TEMPLATE_SOURCE, adrs).map((problem) => problem.file)).toEqual(["0002", "0003-third.md"]);
  });
});

describe("the repository", () => {
  test("has consistent ADRs", () => {
    expect(main(REPO_ROOT)).toBe(0);
  });
});

/**
 * Checks the architecture decision records of `docs/dev/decisions/`: numbering, title, fields and sections.
 *
 * Numbers are unique and sequential from 0001, each file starts with `# NNNN. Title` matching its name, and holds
 * the fields and the sections of the template, in its order. The template is read, not copied here: changing it
 * changes the check. Links between ADRs are checked by `check:links`.
 *
 * @module
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { Lexer, type Token, type Tokens } from "marked";

import { ADR_DIRECTORY, ADR_TEMPLATE_FILE, MARKDOWN_EXTENSION, REPO_ROOT } from "./config";

/** An ADR that breaks a rule. */
export type AdrProblem = {
  /** File name of the ADR, in the decisions directory. */
  readonly file: string;
  /** Full sentence that says what is wrong. */
  readonly message: string;
};

/** What every ADR must hold, read from the template. */
export type AdrTemplate = {
  /** Names of the fields of the list under the title (`Status`, `Date`, `Issue`), in order. */
  readonly fields: readonly string[];
  /** Titles of the second-level sections, in order. */
  readonly sections: readonly string[];
};

/** An ADR file to check: its name and its content. */
export type AdrFile = {
  readonly file: string;
  readonly source: string;
};

/** File name of an ADR: a four-digit number, then a title in kebab-case. */
const ADR_FILE_NAME = /^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;

/** A field of the list under the title: `Name: value`. */
const FIELD = /^([A-Z][A-Za-z ]*): (.+)$/;

/** Accepted statuses: proposed, accepted, or superseded by a link to the ADR that replaces it. */
const STATUS = /^(?:proposed|accepted|superseded by \[(\d{4})\]\((\d{4})-[a-z0-9-]+\.md\))$/;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const ISSUE = /^#\d+$/;

const ADR_NUMBER_DIGITS = 4;

const TITLE_DEPTH = 1;

const SECTION_DEPTH = 2;

/**
 * Reads the field names and section titles that the template sets.
 *
 * @returns The fields of the list under the title and the second-level sections, in order.
 */
export function readTemplate(source: string): AdrTemplate {
  const tokens = Lexer.lex(source);

  return {
    fields: fieldItems(tokens).map((item) => FIELD.exec(item.text)?.[1] ?? item.text),
    sections: headings(tokens, SECTION_DEPTH),
  };
}

function headings(tokens: readonly Token[], depth: number): string[] {
  return tokens
    .filter((token): token is Tokens.Heading => token.type === "heading" && token.depth === depth)
    .map((heading) => heading.text);
}

/** Items of the first list of the file: the fields under the title. */
function fieldItems(tokens: readonly Token[]): Tokens.ListItem[] {
  return tokens.find((token): token is Tokens.List => token.type === "list")?.items ?? [];
}

function formatAdrNumber(value: number): string {
  return String(value).padStart(ADR_NUMBER_DIGITS, "0");
}

/** Tells whether the value is a YYYY-MM-DD day that exists: parsing rolls 30 February over to March. */
function isCalendarDate(value: string): boolean {
  const time = DATE.test(value) ? Date.parse(value) : Number.NaN;

  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

function checkField(name: string, value: string, numbers: ReadonlySet<string>): string | undefined {
  switch (name) {
    case "Status": {
      const status = STATUS.exec(value);

      if (status === null) {
        return `The status "${value}" is not proposed, accepted or "superseded by [NNNN](NNNN-title.md)".`;
      }

      const [, label, target] = status;

      if (label !== undefined && (label !== target || !numbers.has(label))) {
        return `The status "${value}" does not point to an existing ADR under its own number.`;
      }

      return undefined;
    }

    case "Date": {
      return isCalendarDate(value) ? undefined : `The date "${value}" is not a valid YYYY-MM-DD date.`;
    }

    case "Issue": {
      return ISSUE.test(value) ? undefined : `The issue "${value}" is not a reference of the form #N.`;
    }

    default: {
      return undefined;
    }
  }
}

function checkTitle(tokens: readonly Token[], number: string): string[] {
  const titles = headings(tokens, TITLE_DEPTH);

  return titles.length === 1 && titles[0]?.startsWith(`${number}. `) === true
    ? []
    : [`The file must have one title of the form "# ${number}. Title".`];
}

function checkFields(tokens: readonly Token[], template: AdrTemplate, numbers: ReadonlySet<string>): string[] {
  const fields = fieldItems(tokens).map((item) => FIELD.exec(item.text));
  const names = fields.map((field) => field?.[1] ?? "");
  const order =
    names.join("|") === template.fields.join("|")
      ? []
      : [`The list under the title must hold the fields ${template.fields.join(", ")}, in this order.`];
  const values = fields.flatMap((field) => {
    const [, name = "", value = ""] = field ?? [];
    const message = checkField(name, value, numbers);

    return message === undefined ? [] : [message];
  });

  return [...order, ...values];
}

function checkSections(tokens: readonly Token[], template: AdrTemplate): string[] {
  return headings(tokens, SECTION_DEPTH).join("|") === template.sections.join("|")
    ? []
    : [`The sections must be ${template.sections.join(", ")}, in this order.`];
}

/**
 * Checks one ADR against the template: title, fields and sections.
 *
 * @param numbers - Numbers of the existing ADRs.
 * @returns The problems of this ADR, empty when it follows the template.
 */
export function checkAdr(adr: AdrFile, template: AdrTemplate, numbers: ReadonlySet<string>): AdrProblem[] {
  const number = adrNumberOf(adr.file);

  if (number === undefined) {
    return [{ file: adr.file, message: "The file name is not a four-digit number followed by a title in kebab-case." }];
  }

  const tokens = Lexer.lex(adr.source);
  const messages = [
    ...checkTitle(tokens, number),
    ...checkFields(tokens, template, numbers),
    ...checkSections(tokens, template),
  ];

  return messages.map((message) => ({ file: adr.file, message }));
}

function adrNumberOf(file: string): string | undefined {
  return ADR_FILE_NAME.exec(file)?.[1];
}

function findDuplicateNumbers(files: readonly string[]): AdrProblem[] {
  const problems: AdrProblem[] = [];
  const firstFileByNumber = new Map<number, string>();

  for (const file of files) {
    const number = adrNumberOf(file);

    if (number === undefined) {
      continue;
    }

    const other = firstFileByNumber.get(Number(number));

    if (other === undefined) {
      firstFileByNumber.set(Number(number), file);
    } else {
      problems.push({ file, message: `The number ${number} is already used by ${other}.` });
    }
  }

  return problems;
}

function findMissingNumbers(numbers: ReadonlySet<number>): AdrProblem[] {
  const problems: AdrProblem[] = [];

  for (let expected = 1; expected <= Math.max(0, ...numbers); expected += 1) {
    if (!numbers.has(expected)) {
      const missing = formatAdrNumber(expected);

      problems.push({ file: missing, message: `The number ${missing} is missing: numbers must follow each other.` });
    }
  }

  return problems;
}

/**
 * Checks that the ADR numbers are unique and follow each other from 0001, without a gap.
 *
 * @param files - File names of the ADRs, template excluded.
 * @returns The numbering problems, empty when the numbers are 0001 to N.
 */
export function checkNumbering(files: readonly string[]): AdrProblem[] {
  const numbers = files.flatMap((file) => {
    const number = adrNumberOf(file);

    return number === undefined ? [] : [Number(number)];
  });

  return [...findDuplicateNumbers(files), ...findMissingNumbers(new Set(numbers))];
}

/**
 * Checks every ADR of a set against the template and the numbering rules.
 *
 * @param adrs - The ADRs, template excluded.
 * @returns Every problem found, empty when the ADRs are consistent.
 */
export function findAdrProblems(templateSource: string, adrs: readonly AdrFile[]): AdrProblem[] {
  const template = readTemplate(templateSource);
  const numbers = new Set(adrs.map((adr) => adrNumberOf(adr.file) ?? ""));

  return [...checkNumbering(adrs.map((adr) => adr.file)), ...adrs.flatMap((adr) => checkAdr(adr, template, numbers))];
}

/**
 * Runs the check on the decisions directory of a root and reports the result on the standard streams.
 *
 * @returns The process exit code: 0 when every ADR follows the rules, 1 otherwise.
 */
export function main(root: string): number {
  const directory = join(root, ADR_DIRECTORY);
  const adrs = readdirSync(directory)
    .filter((file) => file.endsWith(MARKDOWN_EXTENSION) && file !== ADR_TEMPLATE_FILE)
    .toSorted()
    .map((file) => ({ file, source: readFileSync(join(directory, file), "utf8") }));
  const problems = findAdrProblems(readFileSync(join(directory, ADR_TEMPLATE_FILE), "utf8"), adrs);

  for (const problem of problems) {
    process.stderr.write(`${ADR_DIRECTORY}/${problem.file}: ${problem.message}\n`);
  }

  if (problems.length > 0) {
    process.stderr.write(`${problems.length} problem(s) in the ADRs.\n`);

    return 1;
  }

  process.stdout.write(`${adrs.length} ADR(s) checked: numbered from 0001 without a gap, each follows the template.\n`);

  return 0;
}

if (import.meta.main) {
  process.exit(main(REPO_ROOT));
}

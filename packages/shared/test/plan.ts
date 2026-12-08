import { readFileSync } from "node:fs";
import { join } from "node:path";

const PLAN_DIR = join(import.meta.dir, "..", "..", "..", "docs", "dev", "plan");

function readPlanFile(name: string): string {
  return readFileSync(join(PLAN_DIR, name), "utf8");
}

type EnvironmentValueKind = "defaults" | "maximums";

/**
 * Returns the default or maximum values given in a row of the environment variable table of `operations.md`.
 *
 * @param variable Name of a variable listed in the row.
 * @param kind Which values to read.
 * @returns The values in their order, from "defaults: 100 and 10,000" or "maximums: 1,000 and 1,000,000".
 * @throws {Error} If the row of the variable lists no values of this kind.
 */
export function environmentValues(variable: string, kind: EnvironmentValueKind): number[] {
  const row = readPlanFile("operations.md")
    .split("\n")
    .find((line) => line.includes(`\`${variable}\``));
  const values = row === undefined ? undefined : new RegExp(String.raw`${kind}: ([\d,]+ and [\d,]+)`).exec(row)?.[1];

  if (values === undefined) {
    throw new Error(`The variable ${variable} has no ${kind} in operations.md.`);
  }

  return values.split(" and ").map((value) => Number(value.replaceAll(",", "")));
}

/** The "Profile photo" rule of `functional.md`, as read from its table row. */
export type ProfilePhotoRule = {
  /** Largest size in MiB, from "at most 5 MiB". */
  readonly maxMiB: number;
  /** Accepted formats in the order of the row, from "jpeg, png or webp". */
  readonly formats: readonly string[];
};

/**
 * Returns the profile photo rule written in the business rules table of `functional.md`.
 *
 * @returns The size limit and the accepted formats.
 */
export function profilePhotoRule(): ProfilePhotoRule {
  const row = readPlanFile("functional.md")
    .split("\n")
    .find((line) => line.startsWith("| Profile photo"));
  const maxMiB = row === undefined ? undefined : /at most (\d+) MiB/.exec(row)?.[1];
  const formats = row === undefined ? undefined : /Optional, ([a-z, ]+?), at most/.exec(row)?.[1];

  if (maxMiB === undefined || formats === undefined) {
    throw new Error("The Profile photo rule of functional.md has no size limit or no formats.");
  }

  return {
    maxMiB: Number(maxMiB),
    formats: formats.split(/, | or /),
  };
}

/**
 * Returns the minimum password length written in the authentication section of `security.md`.
 *
 * @returns The minimum number of characters of a password.
 */
export function passwordMinLength(): number {
  const length = /Passwords hashed by better-auth \(scrypt\), minimum length (\d+)/.exec(
    readPlanFile("security.md"),
  )?.[1];

  if (length === undefined) {
    throw new Error("The authentication section of security.md gives no minimum password length.");
  }

  return Number(length);
}

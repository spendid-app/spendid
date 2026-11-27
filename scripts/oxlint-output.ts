import { isJsonObject } from "./json";

/** A diagnostic of `oxlint --format json`, reduced to the fields the tests read. */
type OxlintDiagnostic = {
  readonly code: string;
  readonly filename: string;
  readonly labels: readonly {
    readonly span: {
      readonly line: number;
    };
  }[];
};

/** The output of `oxlint --format json`, reduced to the fields the tests read. */
export type OxlintOutput = {
  readonly diagnostics: readonly OxlintDiagnostic[];
};

function isLabel(value: unknown): boolean {
  return isJsonObject(value) && isJsonObject(value["span"]) && typeof value["span"]["line"] === "number";
}

function isDiagnostic(value: unknown): value is OxlintDiagnostic {
  return (
    isJsonObject(value) &&
    typeof value["code"] === "string" &&
    typeof value["filename"] === "string" &&
    Array.isArray(value["labels"]) &&
    value["labels"].every(isLabel)
  );
}

/**
 * Parses the standard output of `oxlint --format json`.
 *
 * @param output - The text printed by oxlint.
 * @returns The diagnostics, with the fields the tests read.
 * @throws {Error} If the text is not JSON or does not hold a list of diagnostics.
 */
export function parseOxlintOutput(output: string): OxlintOutput {
  const parsed: unknown = JSON.parse(output);

  if (!isJsonObject(parsed) || !Array.isArray(parsed["diagnostics"]) || !parsed["diagnostics"].every(isDiagnostic)) {
    throw new Error("The oxlint output does not hold a list of diagnostics.");
  }

  return {
    diagnostics: parsed["diagnostics"],
  };
}

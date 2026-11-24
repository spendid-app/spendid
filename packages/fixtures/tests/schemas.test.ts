import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import Ajv2020, { type ValidateFunction } from "ajv/dist/2020";

/** Folder of the data files, the root of the package. */
const FIXTURES_DIRECTORY = join(import.meta.dir, "..");

/** Folder of the JSON Schema files, one per data file. */
const SCHEMAS_DIRECTORY = join(FIXTURES_DIRECTORY, "schemas");

/** Suffix of a schema file: `split.schema.json` validates `split.json`. */
const SCHEMA_SUFFIX = ".schema.json";

/** JSON files of the package root that configure the package and are not fixtures. */
const PACKAGE_FILES: ReadonlySet<string> = new Set(["package.json", "tsconfig.json"]);

/** A JSON value whose shape is still unknown. */
type JsonObject = Readonly<Record<string, unknown>>;

/** A fixture file with the shape every data file shares: a description and a list of cases. */
type FixtureDocument = {
  readonly description: string;
  readonly cases: readonly JsonObject[];
};

/** A malformed variant of the first case of a fixture file, which its schema must reject. */
type MalformedCase = {
  /** What is wrong with the case, as the test title. */
  readonly title: string;
  /** Data file the case belongs to, as `split.json`. */
  readonly file: string;
  /** Builds the malformed case from the valid one. */
  readonly build: (valid: JsonObject) => JsonObject;
};

const ajv = new Ajv2020({
  strict: true,
  allErrors: true,
});

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function dataFiles(): string[] {
  return readdirSync(FIXTURES_DIRECTORY)
    .filter((file) => file.endsWith(".json") && !PACKAGE_FILES.has(file))
    .toSorted();
}

function schemaFiles(): string[] {
  return readdirSync(SCHEMAS_DIRECTORY)
    .filter((file) => file.endsWith(SCHEMA_SUFFIX))
    .toSorted();
}

function validatorOf(file: string): ValidateFunction {
  const schemaPath = join(SCHEMAS_DIRECTORY, `${basename(file, ".json")}${SCHEMA_SUFFIX}`);
  const schema = readJson(schemaPath);

  if (typeof schema !== "object" || schema === null) {
    throw new Error(`The schema "${schemaPath}" is not a JSON object.`);
  }

  return ajv.compile(schema);
}

function fixtureDocument(file: string): FixtureDocument {
  const document = readJson(join(FIXTURES_DIRECTORY, file));

  if (!validatorOf(file)(document)) {
    throw new Error(`The fixture file "${file}" does not match its schema.`);
  }

  return document as FixtureDocument;
}

/**
 * Builds a document whose only case is the malformed one, round-tripped through JSON as a runner would read it.
 *
 * A property set to `undefined` by the builder is removed, which is how a case drops a required field.
 */
function malformedDocument(malformed: MalformedCase): unknown {
  const valid = fixtureDocument(malformed.file);
  const [first] = valid.cases;

  if (first === undefined) {
    throw new Error(`The fixture file "${malformed.file}" has no case.`);
  }

  return JSON.parse(
    JSON.stringify({
      ...valid,
      cases: [malformed.build(first)],
    }),
  );
}

function firstItem(valid: JsonObject, key: string): JsonObject {
  const list = valid[key];

  if (!Array.isArray(list) || typeof list[0] !== "object" || list[0] === null) {
    throw new Error(`The first case has no object in "${key}".`);
  }

  return list[0] as JsonObject;
}

/** Identifier of the participant used by the malformed settlement cases. */
const PARTICIPANT_ID = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a01";

/** A well-formed settlement expense, which a malformed case breaks on one field. */
const VALID_EXPENSE: JsonObject = {
  type: "expense",
  total: "100",
  payers: [
    {
      participantId: PARTICIPANT_ID,
      amount: "100",
    },
  ],
  shares: [
    {
      participantId: PARTICIPANT_ID,
      amount: "100",
    },
  ],
};

/** Malformed cases, each breaking one rule of the format. */
const MALFORMED_CASES: readonly MalformedCase[] = [
  {
    title: "an amount written as a JSON number",
    file: "split.json",
    build: (valid) => ({
      ...valid,
      total: 1000,
    }),
  },
  {
    title: "a missing expected outcome",
    file: "split.json",
    build: (valid) => ({
      ...valid,
      expected: undefined,
    }),
  },
  {
    title: "an unknown method",
    file: "split.json",
    build: (valid) => ({
      ...valid,
      method: "random",
    }),
  },
  {
    title: "a field that belongs to another method",
    file: "split.json",
    build: (valid) => ({
      ...valid,
      method: "even",
      inputs: [
        {
          ...firstItem(valid, "inputs"),
          weight: 2,
        },
      ],
    }),
  },
  {
    title: "an identifier in uppercase",
    file: "split.json",
    build: (valid) => ({
      ...valid,
      inputs: [{ participantId: "0193A8C2-5E10-7CC1-9A3E-4F2B8D6E1A01" }],
    }),
  },
  {
    title: "both expected shares and an expected error",
    file: "split.json",
    build: (valid) => ({
      ...valid,
      expected: {
        shares: [],
        error: "split.invalid_total",
      },
    }),
  },
  {
    title: "an unknown expense type",
    file: "settlement.json",
    build: (valid) => ({
      ...valid,
      expenses: [
        {
          ...VALID_EXPENSE,
          type: "gift",
        },
      ],
    }),
  },
  {
    title: "a repeat count of zero",
    file: "settlement.json",
    build: (valid) => ({
      ...valid,
      expenses: [
        {
          ...VALID_EXPENSE,
          repeat: 0,
        },
      ],
    }),
  },
  {
    title: "a transfer without a recipient",
    file: "settlement.json",
    build: (valid) => ({
      ...valid,
      expected: {
        balances: [],
        transfers: [
          {
            from: PARTICIPANT_ID,
            amount: "100",
          },
        ],
      },
    }),
  },
  {
    title: "balances without transfers",
    file: "settlement.json",
    build: (valid) => ({
      ...valid,
      expected: { balances: [] },
    }),
  },
];

describe("fixture schemas", () => {
  test("every data file has a schema and every schema has a data file", () => {
    const expected = dataFiles().map((file) => `${basename(file, ".json")}${SCHEMA_SUFFIX}`);

    expect(expected.length).toBeGreaterThan(0);
    expect(schemaFiles()).toEqual(expected);
  });

  test.each(dataFiles())("%s matches its schema", (file) => {
    const validate = validatorOf(file);
    const valid = validate(readJson(join(FIXTURES_DIRECTORY, file)));

    expect(ajv.errorsText(validate.errors)).toBe("No errors");
    expect(valid).toBe(true);
  });

  test.each(MALFORMED_CASES.map((malformed) => [malformed.file, malformed.title, malformed] as const))(
    "%s rejects %s",
    (_file, _title, malformed) => {
      expect(validatorOf(malformed.file)(malformedDocument(malformed))).toBe(false);
    },
  );
});

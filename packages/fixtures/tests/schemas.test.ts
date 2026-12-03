import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import Ajv2020, { type ValidateFunction } from "ajv/dist/2020";

const FIXTURES_DIRECTORY = join(import.meta.dir, "..");

const SCHEMAS_DIRECTORY = join(FIXTURES_DIRECTORY, "schemas");

/** Suffix of a schema file: `split.schema.json` validates `split.json`. */
const SCHEMA_SUFFIX = ".schema.json";

/** Folder of the synchronization scenarios, each file validated by `sync.schema.json`. */
const SYNC_FOLDER = "sync";

const PACKAGE_CONFIG_FILES: ReadonlySet<string> = new Set(["package.json", "tsconfig.json"]);

type JsonObject = Readonly<Record<string, unknown>>;

type FixtureDocument = {
  readonly description: string;
  readonly cases: readonly JsonObject[];
};

type MalformedCase = {
  readonly title: string;
  readonly file: string;
  readonly build: (valid: JsonObject) => JsonObject;
};

const ajv = new Ajv2020({
  strict: true,
  allErrors: true,
});

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function validTable(file: string): JsonObject {
  const table = readJson(join(FIXTURES_DIRECTORY, file));

  if (!isJsonObject(table) || !validatorOf(file)(table)) {
    throw new Error(`The table file "${file}" does not match its schema.`);
  }

  return table;
}

function jsonFilesOf(folder: string): string[] {
  return readdirSync(join(FIXTURES_DIRECTORY, folder))
    .filter((file) => file.endsWith(".json") && !PACKAGE_CONFIG_FILES.has(file))
    .toSorted();
}

/** The synchronization scenarios, as paths relative to the fixtures directory. */
function scenarioFiles(): string[] {
  return jsonFilesOf(SYNC_FOLDER).map((file) => `${SYNC_FOLDER}/${file}`);
}

/** Every data file, as a path relative to the fixtures directory. */
function dataFiles(): string[] {
  return [...jsonFilesOf("."), ...scenarioFiles()];
}

/** Name of the schema of a data file: one per file of the fixtures directory, one for every scenario. */
function schemaNameOf(file: string): string {
  const name = file.startsWith(`${SYNC_FOLDER}/`) ? SYNC_FOLDER : basename(file, ".json");

  return `${name}${SCHEMA_SUFFIX}`;
}

function schemaFiles(): string[] {
  return readdirSync(SCHEMAS_DIRECTORY)
    .filter((file) => file.endsWith(SCHEMA_SUFFIX))
    .toSorted();
}

function validatorOf(file: string): ValidateFunction<FixtureDocument> {
  const schemaPath = join(SCHEMAS_DIRECTORY, schemaNameOf(file));
  const schema = readJson(schemaPath);

  if (typeof schema !== "object" || schema === null) {
    throw new Error(`The schema "${schemaPath}" is not a JSON object.`);
  }

  return ajv.compile<FixtureDocument>(schema);
}

function fixtureDocument(file: string): FixtureDocument {
  const document = readJson(join(FIXTURES_DIRECTORY, file));

  if (!validatorOf(file)(document)) {
    throw new Error(`The fixture file "${file}" does not match its schema.`);
  }

  return document;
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

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstItem(valid: JsonObject, key: string): JsonObject {
  const list = valid[key];
  const first: unknown = Array.isArray(list) ? list[0] : undefined;

  if (!isJsonObject(first)) {
    throw new Error(`The first case has no object in "${key}".`);
  }

  return first;
}

const PARTICIPANT_ID = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a01";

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
    title: "a transfer without a payee",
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
    const expected = [...new Set(dataFiles().map(schemaNameOf))].toSorted();

    expect(scenarioFiles().length).toBeGreaterThan(0);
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

type MalformedTable = {
  readonly title: string;
  readonly file: string;
  readonly build: (valid: JsonObject) => JsonObject;
};

const MALFORMED_TABLES: readonly MalformedTable[] = [
  {
    title: "a currency code in lowercase",
    file: "currencies.json",
    build: (valid) => ({
      ...valid,
      currencies: { eur: 2 },
    }),
  },
  {
    title: "an exponent that no currency has",
    file: "currencies.json",
    build: (valid) => ({
      ...valid,
      currencies: { EUR: 1 },
    }),
  },
  {
    title: "an exponent written as a string",
    file: "currencies.json",
    build: (valid) => ({
      ...valid,
      currencies: { EUR: "2" },
    }),
  },
  {
    title: "a missing publication date",
    file: "currencies.json",
    build: (valid) => ({
      ...valid,
      published: undefined,
    }),
  },
  {
    title: "a missing bound",
    file: "bounds.json",
    build: (valid) => ({
      ...valid,
      shareWeight: { min: 1 },
    }),
  },
  {
    title: "a bound written as a string",
    file: "bounds.json",
    build: (valid) => ({
      ...valid,
      maxAmountMinor: "1000000000000",
    }),
  },
  {
    title: "an unknown split method",
    file: "bounds.json",
    build: (valid) => ({
      ...valid,
      splitMethods: ["even", "random"],
    }),
  },
  {
    title: "a split method listed twice",
    file: "bounds.json",
    build: (valid) => ({
      ...valid,
      splitMethods: ["even", "even"],
    }),
  },
];

describe("fixture tables", () => {
  test.each(MALFORMED_TABLES.map((malformed) => [malformed.file, malformed.title, malformed] as const))(
    "%s rejects %s",
    (_file, _title, malformed) => {
      const valid = validTable(malformed.file);
      const document: unknown = JSON.parse(JSON.stringify(malformed.build(valid)));

      expect(validatorOf(malformed.file)(document)).toBe(false);
    },
  );
});

type MalformedScenario = {
  readonly title: string;
  readonly build: (valid: JsonObject) => JsonObject;
};

function validScenario(): JsonObject {
  const [file] = scenarioFiles();

  if (file === undefined) {
    throw new Error("The sync folder has no scenario.");
  }

  const scenario = readJson(join(FIXTURES_DIRECTORY, file));

  if (!isJsonObject(scenario) || !validatorOf(file)(scenario)) {
    throw new Error(`The scenario "${file}" does not match its schema.`);
  }

  return scenario;
}

function objectsOf(valid: JsonObject, key: string): JsonObject[] {
  const list = valid[key];

  return Array.isArray(list) ? list.filter(isJsonObject) : [];
}

/** Replaces the first step that matches, leaving the others as they are. */
function withStep(
  valid: JsonObject,
  matches: (step: JsonObject) => boolean,
  change: (step: JsonObject) => JsonObject,
): JsonObject {
  const steps = objectsOf(valid, "steps");
  const index = steps.findIndex(matches);

  if (index < 0) {
    throw new Error("The scenario has no step to break.");
  }

  return {
    ...valid,
    steps: steps.with(index, change(steps[index] ?? {})),
  };
}

function isExpenseWrite(step: JsonObject): boolean {
  const mutation = step["mutation"];

  return step["action"] === "write" && isJsonObject(mutation) && mutation["type"] === "expense.upsert";
}

/** Changes the expense of the first write of an expense. */
function withFirstExpense(valid: JsonObject, change: (expense: JsonObject) => JsonObject): JsonObject {
  return withStep(valid, isExpenseWrite, (step) => {
    const mutation = isJsonObject(step["mutation"]) ? step["mutation"] : {};
    const expense = isJsonObject(mutation["expense"]) ? mutation["expense"] : {};

    return {
      ...step,
      mutation: {
        ...mutation,
        expense: change(expense),
      },
    };
  });
}

function expectedOf(valid: JsonObject): JsonObject {
  return isJsonObject(valid["expected"]) ? valid["expected"] : {};
}

const MALFORMED_SCENARIOS: readonly MalformedScenario[] = [
  {
    title: "a name that is not in kebab case",
    build: (valid) => ({
      ...valid,
      name: "Multi client session",
    }),
  },
  {
    title: "an account given as a bare name",
    build: (valid) => ({
      ...valid,
      accounts: ["Owner"],
    }),
  },
  {
    title: "a client without an account",
    build: (valid) => ({
      ...valid,
      clients: [{ name: "owner-phone" }],
    }),
  },
  {
    title: "a step with an unknown action",
    build: (valid) =>
      withStep(
        valid,
        (step) => step["action"] === "pull",
        (step) => ({
          ...step,
          action: "teleport",
        }),
      ),
  },
  {
    title: "a push that the network delays instead of losing",
    build: (valid) =>
      withStep(
        valid,
        (step) => step["action"] === "sync",
        (step) => ({
          ...step,
          action: "push",
          network: "slow",
        }),
      ),
  },
  {
    title: "a write without its mutationId",
    build: (valid) =>
      withStep(valid, isExpenseWrite, (step) => ({
        ...step,
        mutationId: undefined,
      })),
  },
  {
    title: "a mutationId in uppercase",
    build: (valid) =>
      withStep(valid, isExpenseWrite, (step) => ({
        ...step,
        mutationId: "0193A8C2-0000-7000-8000-000000000004",
      })),
  },
  {
    title: "an expense amount written as a JSON number",
    build: (valid) =>
      withFirstExpense(valid, (expense) => ({
        ...expense,
        amount: 9000,
      })),
  },
  {
    title: "a share input of another split method",
    build: (valid) =>
      withFirstExpense(valid, (expense) => ({
        ...expense,
        splitMethod: "even",
        shares: [
          {
            participantId: PARTICIPANT_ID,
            weight: 2,
          },
        ],
      })),
  },
  {
    title: "an expected outcome without its pulls",
    build: (valid) => ({
      ...valid,
      expected: {
        ...expectedOf(valid),
        pulls: undefined,
      },
    }),
  },
  {
    title: "a result that does not tell whether it was replayed",
    build: (valid) => ({
      ...valid,
      expected: {
        ...expectedOf(valid),
        batches: [
          {
            client: "owner-phone",
            results: [
              {
                mutationId: PARTICIPANT_ID,
                status: "applied",
                code: null,
                rev: 1,
              },
            ],
          },
        ],
      },
    }),
  },
];

describe("synchronization scenarios", () => {
  test.each(scenarioFiles())("%s is named after its file", (file) => {
    const scenario = readJson(join(FIXTURES_DIRECTORY, file));

    expect(isJsonObject(scenario) ? scenario["name"] : undefined).toBe(basename(file, ".json"));
  });

  test.each(MALFORMED_SCENARIOS.map((malformed) => [malformed.title, malformed] as const))(
    "the schema rejects %s",
    (_title, malformed) => {
      const [file = ""] = scenarioFiles();
      const document: unknown = JSON.parse(JSON.stringify(malformed.build(validScenario())));

      expect(validatorOf(file)(document)).toBe(false);
    },
  );
});

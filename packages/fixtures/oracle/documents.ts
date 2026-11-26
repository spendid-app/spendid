import { readFileSync } from "node:fs";
import { join } from "node:path";

import Ajv2020, { type SchemaObject, type ValidateFunction } from "ajv/dist/2020";

import type { FixtureDocument, SettlementCase, SplitCase } from "./fixtures";

const SCHEMAS_DIRECTORY = join(import.meta.dir, "..", "schemas");

const ajv = new Ajv2020({
  strict: true,
  allErrors: true,
});

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function readSchema(file: string): SchemaObject {
  const schema = readJson(join(SCHEMAS_DIRECTORY, file));

  if (typeof schema !== "object" || schema === null) {
    throw new Error(`The schema "${file}" is not a JSON object.`);
  }

  return schema;
}

const validateSplitDocument = ajv.compile<FixtureDocument<SplitCase>>(readSchema("split.schema.json"));

const validateSettlementDocument = ajv.compile<FixtureDocument<SettlementCase>>(readSchema("settlement.schema.json"));

function readDocument<Case>(path: string, validate: ValidateFunction<FixtureDocument<Case>>): FixtureDocument<Case> {
  const document = readJson(path);

  if (!validate(document)) {
    throw new Error(`The fixture file "${path}" does not match its schema: ${ajv.errorsText(validate.errors)}.`);
  }

  return document;
}

/**
 * Reads `split.json` or a file of the same format, checked against its JSON Schema.
 *
 * @param path - Path of the file.
 * @returns The document.
 * @throws {Error} If the file is not valid JSON or does not match the schema.
 */
export function readSplitDocument(path: string): FixtureDocument<SplitCase> {
  return readDocument(path, validateSplitDocument);
}

/**
 * Reads `settlement.json` or a file of the same format, checked against its JSON Schema.
 *
 * @param path - Path of the file.
 * @returns The document.
 * @throws {Error} If the file is not valid JSON or does not match the schema.
 */
export function readSettlementDocument(path: string): FixtureDocument<SettlementCase> {
  return readDocument(path, validateSettlementDocument);
}

import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Path of the reference API contract, from this folder. */
const CONTRACT_PATH = join(import.meta.dir, "..", "..", "..", "docs", "dev", "plan", "openapi.yaml");

/** Subset of a JSON Schema of the API contract. */
export type ContractSchema = {
  readonly type?: string;
  readonly enum?: readonly string[];
  readonly required?: readonly string[];
  readonly properties?: Readonly<Record<string, ContractSchema>>;
  readonly $ref?: string;
};

/** Subset of an OpenAPI document: its named schemas. */
export type OpenApiDocument = {
  readonly components?: {
    readonly schemas?: Readonly<Record<string, ContractSchema>>;
  };
};

const contract = Bun.YAML.parse(readFileSync(CONTRACT_PATH, "utf8")) as OpenApiDocument;

/**
 * Reads a named schema of the reference API contract.
 *
 * @param name - Name of the schema under `components.schemas`.
 * @returns The schema.
 * @throws {Error} If the contract has no schema of that name.
 */
export function contractSchema(name: string): ContractSchema {
  const schema = contract.components?.schemas?.[name];

  if (schema === undefined) {
    throw new Error(`The API contract has no schema named ${name}.`);
  }

  return schema;
}

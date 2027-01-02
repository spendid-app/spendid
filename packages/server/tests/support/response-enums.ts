import { isObject, readExportedSchemas } from "./exported-schemas";

/** An enum that a response of the exported document holds, where it stands and its values. */
export type ResponseEnum = {
  /** Schema and property of the enum, such as `Change.entity`, `[]` marking the items of an array. */
  readonly location: string;
  readonly values: readonly string[];
};

/**
 * Lists the enums that the responses of the exported OpenAPI document hold, through every schema they reference.
 *
 * @returns Each enum with its location, sorted by location.
 */
export function readResponseEnums(): ResponseEnum[] {
  const enums = new Map<string, readonly string[]>();

  for (const { location, schema } of readExportedSchemas(({ responses }) =>
    isObject(responses) ? Object.values(responses) : [],
  )) {
    if (Array.isArray(schema["enum"])) {
      enums.set(location, schema["enum"].map(String));
    }
  }

  return [...enums.entries()]
    .map(([location, values]) => ({ location, values }))
    .toSorted((first, second) => first.location.localeCompare(second.location));
}

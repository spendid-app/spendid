import { compareText } from "./compare";

function compareKeys([left]: readonly [string, unknown], [right]: readonly [string, unknown]): number {
  return compareText(left, right);
}

/**
 * Writes a JSON value with the keys of every object in order, so that two copies of the same value give the same text.
 *
 * Arrays keep their order, which carries meaning; object keys are sorted by their UTF-16 code units, at every level.
 * Keys whose value is `undefined` are left out, as `JSON.stringify` does.
 *
 * @param value - Value read from JSON.
 * @returns Its canonical JSON text.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }

  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .toSorted(compareKeys);

    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")}}`;
  }

  return JSON.stringify(value);
}

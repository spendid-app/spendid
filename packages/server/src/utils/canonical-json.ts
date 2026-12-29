import { compareText } from "./compare";

function compareKeys([left]: readonly [string, unknown], [right]: readonly [string, unknown]): number {
  return compareText(left, right);
}

/** Adds the pieces of the text of a value to a list, joined only once so that no level copies the text below it. */
function writeCanonicalJson(value: unknown, pieces: string[]): void {
  if (Array.isArray(value)) {
    pieces.push("[");

    for (const [index, item] of value.entries()) {
      if (index > 0) {
        pieces.push(",");
      }

      writeCanonicalJson(item, pieces);
    }

    pieces.push("]");

    return;
  }

  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .toSorted(compareKeys);

    pieces.push("{");

    for (const [index, [key, entry]] of entries.entries()) {
      pieces.push(index > 0 ? "," : "", JSON.stringify(key), ":");
      writeCanonicalJson(entry, pieces);
    }

    pieces.push("}");

    return;
  }

  pieces.push(JSON.stringify(value));
}

/**
 * Writes a JSON value with the keys of every object in order, so that two copies of the same value give the same text.
 *
 * Arrays keep their order, which carries meaning; object keys are sorted by their UTF-16 code units, at every level.
 * Keys whose value is `undefined` are left out, as `JSON.stringify` does.
 */
export function canonicalJson(value: unknown): string {
  const pieces: string[] = [];

  writeCanonicalJson(value, pieces);

  return pieces.join("");
}

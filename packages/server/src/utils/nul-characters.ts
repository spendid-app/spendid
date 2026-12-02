/**
 * Character that a text input may never hold: PostgreSQL refuses it in a `text` column, SQLite stores it.
 *
 * Every input is checked for it before it reaches the database, so that both engines answer the same.
 */
const NUL_CHARACTER = "\u0000";

/** Keys from the root of a value down to one of its parts. */
export type ValuePath = readonly string[];

function isPlainObject(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}

function findInEntries(entries: ReadonlyArray<readonly [string, unknown]>, path: ValuePath): ValuePath | undefined {
  for (const [key, child] of entries) {
    const childPath = [...path, key];

    if (holdsNulCharacter(key)) {
      return childPath;
    }

    const found = findNulCharacterAt(child, childPath);

    if (found !== undefined) {
      return found;
    }
  }

  return undefined;
}

/**
 * Tells whether a text holds a NUL character.
 *
 * @param text - Text read from a request, already decoded.
 * @returns `true` when the text holds at least one.
 */
export function holdsNulCharacter(text: string): boolean {
  return text.includes(NUL_CHARACTER);
}

function findNulCharacterAt(value: unknown, path: ValuePath): ValuePath | undefined {
  if (typeof value === "string") {
    return holdsNulCharacter(value) ? path : undefined;
  }

  if (Array.isArray(value)) {
    return findInEntries(
      value.map((item: unknown, index): readonly [string, unknown] => [String(index), item]),
      path,
    );
  }

  if (isPlainObject(value)) {
    return findInEntries(Object.entries(value), path);
  }

  return undefined;
}

/**
 * Finds the first text of an input that holds a NUL character, in its values or in the keys of its objects.
 *
 * Arrays and plain objects are walked; any other object, such as an uploaded file, is not text and is left out.
 *
 * @param value - Input as parsed from a request: path parameters, query, JSON body or form.
 * @returns The keys from the root down to the text or the key that holds it, empty for a text root, or `undefined`.
 */
export function findNulCharacter(value: unknown): ValuePath | undefined {
  return findNulCharacterAt(value, []);
}

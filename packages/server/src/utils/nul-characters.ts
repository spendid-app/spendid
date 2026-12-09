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

/**
 * Tells whether a text holds a NUL character.
 *
 * @param text - Text read from a request, already decoded.
 * @returns `true` when the text holds at least one.
 */
export function holdsNulCharacter(text: string): boolean {
  return text.includes(NUL_CHARACTER);
}

/** Looks into one key and its value; the path it returns starts at that key. */
function findInEntry(key: string, child: unknown): ValuePath | undefined {
  if (holdsNulCharacter(key)) {
    return [key];
  }

  const found = findNulCharacterIn(child);

  return found === undefined ? undefined : [key, ...found];
}

/** Finds the path to the first NUL character below a value, built only once one is found. */
function findNulCharacterIn(value: unknown): ValuePath | undefined {
  if (typeof value === "string") {
    return holdsNulCharacter(value) ? [] : undefined;
  }

  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const found = findInEntry(String(index), item);

      if (found !== undefined) {
        return found;
      }
    }

    return undefined;
  }

  if (isPlainObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      const found = findInEntry(key, child);

      if (found !== undefined) {
        return found;
      }
    }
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
  return findNulCharacterIn(value);
}

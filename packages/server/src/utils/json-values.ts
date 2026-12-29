const QUOTE = '"'.charCodeAt(0);
const BACKSLASH = "\\".charCodeAt(0);
const COMMA = ",".charCodeAt(0);
const OPENING_BRACKET = "[".charCodeAt(0);
const OPENING_BRACE = "{".charCodeAt(0);

/**
 * Counts the values that parsing a JSON text would create, without parsing it.
 *
 * Every value but the first follows a comma or the opening of its list or object, so counting those bounds them. What
 * a string holds is skipped. A text that is not JSON gets a number too: parsing it is what refuses it.
 *
 * @param text - JSON text.
 * @param max - Number at which the count stops.
 * @returns An upper bound of the number of values, one more for each list or object that is empty; `max` at most.
 */
export function countJsonValues(text: string, max: number = Number.POSITIVE_INFINITY): number {
  let count = 1;
  let inString = false;

  for (let index = 0; index < text.length && count < max; index += 1) {
    const character = text.charCodeAt(index);

    if (character === QUOTE) {
      inString = !inString;
    } else if (inString) {
      // The character after a backslash never ends the string.
      index += character === BACKSLASH ? 1 : 0;
    } else if (character === COMMA || character === OPENING_BRACKET || character === OPENING_BRACE) {
      count += 1;
    }
  }

  return count;
}

/**
 * Keeps each result of a function of strings, to create a costly object only once.
 *
 * An `Intl` formatter costs far more to create than to use, and a list that scrolls writes its texts at each frame.
 * The results are never dropped: only for arguments that take few values, such as a locale or a currency.
 *
 * @param create - Makes the result for the arguments, which it must depend on alone.
 */
export function memoize<Arguments extends readonly string[], Result>(
  create: (...args: Arguments) => Result,
): (...args: Arguments) => Result {
  const results = new Map<string, Result>();

  return function memoized(...args: Arguments): Result {
    const key = JSON.stringify(args);
    const known = results.get(key);

    if (known !== undefined) {
      return known;
    }

    const result = create(...args);
    results.set(key, result);

    return result;
  };
}

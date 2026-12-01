/**
 * Creates a sequence of fixed UUIDv7 literals, numbered from 1.
 *
 * Each test file creates its own sequence, so the identifiers it uses never depend on the files that ran before it.
 *
 * @returns The function that gives the next identifier of the sequence.
 */
export function fixedIdSequence(): () => string {
  let nextIdSuffix = 1;

  return function nextId(): string {
    const suffix = String(nextIdSuffix).padStart(12, "0");

    nextIdSuffix += 1;

    return `0190a5c0-0000-7000-8000-${suffix}`;
  };
}

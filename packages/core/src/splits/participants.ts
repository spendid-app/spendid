import type { Comparison } from "../money/operations";

const CANONICAL_UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/u;

/**
 * Tells whether a participant identifier is a UUID in lowercase canonical form.
 *
 * The form is `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx` with lowercase hexadecimal digits, the only one for which
 * {@link compareParticipantIds} matches the byte order of the UUID.
 *
 * @param participantId - The identifier to check.
 * @returns `true` if the identifier is in lowercase canonical form.
 */
export function isCanonicalParticipantId(participantId: string): boolean {
  return CANONICAL_UUID.test(participantId);
}

/**
 * Compares two participant identifiers in lowercase canonical form, code unit by code unit.
 *
 * For such strings, the hyphens sit at the same positions and the digits `0-9` sort before `a-f`, so this order is the
 * byte order of the UUIDs. Usable as an `Array.prototype.sort` comparator.
 *
 * @returns `-1` if `a` comes first, `0` if they are equal, `1` if `b` comes first.
 */
export function compareParticipantIds(a: string, b: string): Comparison {
  if (a < b) {
    return -1;
  }

  return a > b ? 1 : 0;
}

import { compareOrdered } from "../compare";
import type { Comparison } from "../money/operations";
import { InvalidParticipantIdError } from "./errors";

const CANONICAL_UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/u;

/**
 * Checks that a participant identifier is a UUID in lowercase canonical form.
 *
 * The form is `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx` with lowercase hexadecimal digits, the only one for which
 * {@link compareParticipantIds} matches the byte order of the UUID.
 *
 * @param participantId - The identifier to check.
 * @returns The identifier, unchanged.
 * @throws {InvalidParticipantIdError} If the identifier is not in lowercase canonical form.
 */
export function readParticipantId(participantId: string): string {
  if (!CANONICAL_UUID.test(participantId)) {
    throw new InvalidParticipantIdError(participantId);
  }

  return participantId;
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
  return compareOrdered(a, b);
}

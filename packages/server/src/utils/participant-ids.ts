/** Payer, share or balance, which its participant sorts. */
type ParticipantEntry = {
  readonly participantId: string;
};

/**
 * Compares two entries by participant, code unit by code unit, usable as an `Array.prototype.sort` comparator.
 *
 * For identifiers in lowercase canonical form, which every stored identifier is, this is the byte order of the UUIDs:
 * the order in which `core` sorts the shares and balances it computes. SQL `order by` is not used for it, since the
 * collation of PostgreSQL may order text differently.
 *
 * @returns A negative number if `a` comes first, zero if both have the same participant, a positive number otherwise.
 */
export function compareByParticipant(a: ParticipantEntry, b: ParticipantEntry): number {
  if (a.participantId === b.participantId) {
    return 0;
  }

  return a.participantId < b.participantId ? -1 : 1;
}

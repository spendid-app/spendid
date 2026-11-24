import { compareOrdered } from "../compare";
import { compareParticipantIds } from "./participants";

/**
 * A participant and a non-negative integer: its weight on the way in, its share in minor units on the way out.
 *
 * The weight is 1 in the `even` method, else the weight, the basis points or the amount.
 */
export interface ParticipantValue {
  /** Identifier of the participant, in lowercase canonical form. */
  readonly participantId: string;
  /** The integer value, never negative. */
  readonly value: bigint;
}

/** Floor share and remainder of one participant, before the leftover units are handed out. */
interface PartialShare {
  readonly participantId: string;
  readonly quotient: bigint;
  readonly remainder: bigint;
}

/**
 * Orders two partial shares for the leftover units: larger remainder first, then smaller identifier first.
 *
 * Identifiers are distinct, so this is a total order and the ranking does not depend on the input order or on the
 * stability of the sort.
 */
function compareForLeftover(a: PartialShare, b: PartialShare): number {
  return compareOrdered(b.remainder, a.remainder) || compareParticipantIds(a.participantId, b.participantId);
}

/**
 * Splits `total` minor units in proportion to integer weights by the largest remainder method.
 *
 * The computation uses exact `bigint` arithmetic only:
 *
 * 1. `W` is the sum of the weights.
 * 2. For each participant, `p = total × weight`, `quotient = floor(p / W)` and
 *    `remainder = p mod W` (all operands are non-negative, so truncation is the floor).
 * 3. `leftover = total − Σ quotient`. Since `Σ remainder = W × leftover` and each remainder is
 *    below `W`, `leftover` is between 0 and n − 1.
 * 4. Participants are ranked by remainder, largest first, then by identifier, smallest first;
 *    the first `leftover` of the ranking get `quotient + 1`, the others `quotient`.
 *
 * The shares sum to `total`, and each differs from the exact rational share `total × weight / W`
 * by less than one unit.
 *
 * @param total - Number of minor units to split, zero or positive.
 * @param weights - At least one participant, distinct identifiers in lowercase canonical form,
 * weights of at least 1.
 * @returns The share of each participant, in the order of `weights`.
 */
export function allocateLargestRemainder(total: bigint, weights: readonly ParticipantValue[]): ParticipantValue[] {
  let weightSum = 0n;

  for (const entry of weights) {
    weightSum += entry.value;
  }

  let leftover = total;
  const partials: PartialShare[] = [];

  for (const entry of weights) {
    const product = total * entry.value;
    const quotient = product / weightSum;

    partials.push({
      participantId: entry.participantId,
      quotient,
      remainder: product % weightSum,
    });
    leftover -= quotient;
  }

  const receivers = new Set(
    partials
      .toSorted(compareForLeftover)
      .filter((_, rank) => BigInt(rank) < leftover)
      .map((partial) => partial.participantId),
  );

  return partials.map((partial) => ({
    participantId: partial.participantId,
    value: receivers.has(partial.participantId) ? partial.quotient + 1n : partial.quotient,
  }));
}

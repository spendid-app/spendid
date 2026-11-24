import { MAX_AMOUNT_MINOR } from "@spendid/shared";
import * as fc from "fast-check";

/** Bounds on the number of participants of a generated list. */
type ParticipantCount = {
  readonly minLength: number;
  readonly maxLength: number;
};

/** An amount in minor units: small, anywhere up to the cap, or at the cap. */
export const total = fc.oneof(
  fc.integer({
    min: 1,
    max: 1000,
  }),
  fc.integer({
    min: 1,
    max: MAX_AMOUNT_MINOR,
  }),
  fc.integer({
    min: MAX_AMOUNT_MINOR - 1000,
    max: MAX_AMOUNT_MINOR,
  }),
);

/** Distinct identifiers; some share a long prefix so that ties are decided late in the string. */
export function participantIds(count: ParticipantCount): fc.Arbitrary<string[]> {
  return fc.uniqueArray(
    fc.oneof(
      fc.uuid(),
      fc
        .integer({
          min: 0,
          max: 0xff,
        })
        .map((suffix) => `0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a${suffix.toString(16).padStart(2, "0")}`),
    ),
    count,
  );
}

/** Splits `sum` into `count` integers, all positive or, if `allowZero`, zero or positive. */
export function partition(sum: number, count: number, allowZero: boolean): fc.Arbitrary<number[]> {
  if (count === 1) {
    return fc.constant([sum]);
  }

  const cut = fc.integer({
    min: allowZero ? 0 : 1,
    max: allowZero ? sum : sum - 1,
  });
  const cuts = allowZero
    ? fc.array(cut, {
        minLength: count - 1,
        maxLength: count - 1,
      })
    : fc.uniqueArray(cut, {
        minLength: count - 1,
        maxLength: count - 1,
      });

  return cuts.map((points) => {
    const sorted = points.toSorted((a, b) => a - b);
    const bounds = [0, ...sorted, sum];

    return sorted.concat(sum).map((point, index) => point - (bounds[index] ?? 0));
  });
}

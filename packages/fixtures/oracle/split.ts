import { BASIS_POINTS_BOUNDS, type Bounds, PERCENTAGES_TOTAL_BASIS_POINTS, SHARE_WEIGHT_BOUNDS } from "@spendid/shared";

import { outcomeOf, type ParticipantAmount, RuleViolation, type SplitCase, type SplitExpectation } from "./fixtures";
import { assertValidTotal, buildAmount } from "./money";
import { compareRationals, floor, integer, rational, type Rational, subtract } from "./rational";
import { compareUuids, isCanonicalUuid } from "./uuid";

type WeightedParticipant = {
  readonly participantId: string;
  readonly weight: bigint;
};

type ExactShare = {
  readonly participantId: string;
  readonly floor: bigint;
  readonly fraction: Rational;
};

function readBoundedInteger(value: number | undefined, bounds: Bounds, outOfRange: string): bigint {
  if (value === undefined) {
    throw new RuleViolation("split.missing_value");
  }

  if (!Number.isInteger(value) || value < bounds.min || value > bounds.max) {
    throw new RuleViolation(outOfRange);
  }

  return BigInt(value);
}

function readWeight(method: string, input: SplitCase["inputs"][number], amount: bigint | undefined): bigint {
  switch (method) {
    case "even": {
      return 1n;
    }

    case "shares": {
      return readBoundedInteger(input.weight, SHARE_WEIGHT_BOUNDS, "split.weight_out_of_range");
    }

    case "percentages": {
      return readBoundedInteger(input.basisPoints, BASIS_POINTS_BOUNDS, "split.basis_points_out_of_range");
    }

    case "amounts": {
      if (amount === undefined) {
        throw new RuleViolation("split.missing_value");
      }

      if (amount < 0n) {
        throw new RuleViolation("split.negative_amount");
      }

      return amount;
    }

    default: {
      throw new RuleViolation("split.unknown_method");
    }
  }
}

function sumOf(values: readonly bigint[]): bigint {
  return values.reduce((sum, value) => sum + value, 0n);
}

/** Ranks the shares that receive a leftover unit: largest fraction first, then smallest UUID bytes. */
function compareLeftoverRank(a: ExactShare, b: ExactShare): number {
  return compareRationals(b.fraction, a.fraction) || compareUuids(a.participantId, b.participantId);
}

function allocate(total: bigint, participants: readonly WeightedParticipant[]): ParticipantAmount[] {
  const weightSum = sumOf(participants.map(({ weight }) => weight));
  const exact: ExactShare[] = participants.map(({ participantId, weight }) => {
    const share = rational(total * weight, weightSum);
    const whole = floor(share);

    return {
      participantId,
      floor: whole,
      fraction: subtract(share, integer(whole)),
    };
  });
  const leftover = total - sumOf(exact.map((share) => share.floor));
  const winners = new Set(
    exact
      .toSorted(compareLeftoverRank)
      .slice(0, Number(leftover))
      .map(({ participantId }) => participantId),
  );

  return exact.map(({ participantId, floor: whole }) => ({
    participantId,
    amount: String(winners.has(participantId) ? whole + 1n : whole),
  }));
}

function computeSplit(fixture: SplitCase): SplitExpectation {
  const total = buildAmount(fixture.total, fixture.currency);
  const amounts = fixture.inputs.map((input) =>
    input.amount === undefined ? undefined : buildAmount(input.amount, fixture.currency),
  );

  assertValidTotal(total);

  const participants = readParticipants(fixture, amounts);

  assertWeightSum(fixture.method, sumOf(participants.map(({ weight }) => weight)), total);

  const shares =
    fixture.method === "amounts"
      ? participants.map(({ participantId, weight }) => ({
          participantId,
          amount: String(weight),
        }))
      : allocate(total, participants);

  return { shares: shares.toSorted((a, b) => compareUuids(a.participantId, b.participantId)) };
}

function readParticipants(fixture: SplitCase, amounts: readonly (bigint | undefined)[]): WeightedParticipant[] {
  if (fixture.inputs.length === 0) {
    throw new RuleViolation("split.no_participants");
  }

  const seen = new Set<string>();
  const participants = fixture.inputs.map((input, index): WeightedParticipant => {
    if (!isCanonicalUuid(input.participantId)) {
      throw new RuleViolation("split.invalid_participant_id");
    }

    if (seen.has(input.participantId)) {
      throw new RuleViolation("split.duplicate_participant");
    }

    seen.add(input.participantId);

    return {
      participantId: input.participantId,
      weight: readWeight(fixture.method, input, amounts[index]),
    };
  });

  return participants;
}

function assertWeightSum(method: string, weightSum: bigint, total: bigint): void {
  if (method === "percentages" && weightSum !== BigInt(PERCENTAGES_TOTAL_BASIS_POINTS)) {
    throw new RuleViolation("split.percentages_sum_mismatch");
  }

  if (method === "amounts" && weightSum !== total) {
    throw new RuleViolation("split.amounts_sum_mismatch");
  }
}

/**
 * Computes the expected outcome of a split case, independently of `core`.
 *
 * Builds the amounts as a runner does, checks the rules of `computeShares` in its order, then splits the total by the
 * largest remainder over exact fractions: each participant gets the floor of `total × weight / Σ weights`, and the
 * leftover units go to the largest fractional parts, ties broken by the smallest UUID bytes.
 *
 * @returns The shares sorted by UUID bytes, or the code of the first rule the case breaks.
 */
export function splitOracle(fixture: SplitCase): SplitExpectation {
  return outcomeOf(() => computeSplit(fixture));
}

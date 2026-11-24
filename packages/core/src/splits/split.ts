import type { SplitMethod } from "@spendid/shared";

import { fromBigIntMinorUnits, type Money } from "../money/money";
import { allocateLargestRemainder } from "./largest-remainder";
import { compareParticipantIds } from "./participants";
import type { ParticipantShare, ShareInput } from "./types";
import { assertKnownMethod, readParticipantValues, readTotal } from "./validation";

/**
 * Computes the share owed by each participant of an expense.
 *
 * Pure and deterministic: the result depends only on the total, the method and the set of inputs, never on the order of
 * `inputs`. `core_dart` implements the same steps and both pass `packages/fixtures/split.json`.
 *
 * Validation, in this order, stopping at the first failure:
 *
 * 1. The total: a known currency (`money.unknown_currency`) and an amount from 1 to 10^12 minor
 *    units (`split.invalid_total`).
 * 2. The method: one of `even`, `shares`, `amounts`, `percentages` (`split.unknown_method`).
 * 3. At least one input (`split.no_participants`).
 * 4. Each input, in input order: its identifier is a UUID in lowercase canonical form
 *    (`split.invalid_participant_id`) not seen before (`split.duplicate_participant`); the field
 *    of the method is present (`split.missing_value`) and valid: `weight` an integer from 1 to
 *    1000 (`split.weight_out_of_range`), `basisPoints` an integer from 1 to 10,000
 *    (`split.basis_points_out_of_range`), `amount` in the currency of the total
 *    (`money.currency_mismatch`) and not negative (`split.negative_amount`). Fields of other
 *    methods are ignored.
 * 5. The basis points sum to exactly 10,000 (`split.percentages_sum_mismatch`), or the amounts sum
 *    to exactly the total (`split.amounts_sum_mismatch`).
 *
 * Computation, in integers only (`bigint`, never floating point):
 *
 * 1. Each participant gets a weight: 1 for `even`, its `weight` for `shares`, its `basisPoints`
 *    for `percentages`. For `amounts`, the shares are the given amounts and steps 2 to 5 are
 *    skipped.
 * 2. `W` is the sum of the weights; for each participant, `quotient = floor(total × weight / W)`
 *    and `remainder = (total × weight) mod W`. The product `total × weight` can exceed 2^53, which
 *    is why it is never computed in floating point.
 * 3. `leftover = total − Σ quotient`, between 0 and the number of participants minus one.
 * 4. Rank the participants by `remainder`, largest first; on equal remainders, by identifier,
 *    smallest first, comparing the lowercase canonical strings (the byte order of the UUIDs).
 * 5. The first `leftover` participants of the ranking get `quotient + 1`, the others `quotient`.
 *
 * The shares therefore sum to the total, and each is within one minor unit of the exact rational
 * share. For example, 10.00 EUR split evenly in 3 gives 3.34, 3.33 and 3.33, the extra cent going
 * to the smallest identifier.
 *
 * @param total - Amount of the expense.
 * @param method - Split method.
 * @param inputs - One input per participant concerned.
 * @returns One frozen share per participant, in the currency of the total, sorted by identifier
 * (smallest first, as in step 4), whatever the order of `inputs`.
 * @throws {SplitError} If the total or an input breaks a rule above; its `code` names the rule.
 * @throws {CurrencyMismatchError} If an amount is not in the currency of the total.
 * @throws {UnknownCurrencyError} If the currency of the total is not known.
 * @throws {InvalidAmountError} If an amount was not built by the money module and is not a safe
 * integer.
 */
export function computeShares(
  total: Money,
  method: SplitMethod,
  inputs: readonly ShareInput[],
): readonly ParticipantShare[] {
  const totalUnits = readTotal(total);

  assertKnownMethod(method);

  const values = readParticipantValues(totalUnits, total.currency, method, inputs);
  // Stryker disable next-line ConditionalExpression: amounts that sum to the total come out of the allocation unchanged.
  const shares = method === "amounts" ? values : allocateLargestRemainder(totalUnits, values);

  return Object.freeze(
    shares
      .toSorted((a, b) => compareParticipantIds(a.participantId, b.participantId))
      .map((entry) =>
        Object.freeze({
          participantId: entry.participantId,
          share: fromBigIntMinorUnits(entry.value, total.currency),
        }),
      ),
  );
}

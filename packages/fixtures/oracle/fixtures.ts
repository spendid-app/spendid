/** An expected error: the stable code of the first rule the case breaks. */
export type ExpectedError = {
  readonly error: string;
};

/** A participant and an amount in minor units, as a decimal string. */
export type ParticipantAmount = {
  readonly participantId: string;
  readonly amount: string;
};

/** Input of one participant of a split, as the client enters it. */
export type SplitInput = {
  readonly participantId: string;
  readonly weight?: number;
  readonly basisPoints?: number;
  readonly amount?: string;
};

/** The expected outcome of a split case. */
export type SplitExpectation = { readonly shares: readonly ParticipantAmount[] } | ExpectedError;

/** A case of `split.json`. */
export type SplitCase = {
  readonly name: string;
  readonly description: string;
  readonly currency: string;
  readonly total: string;
  readonly method: string;
  readonly inputs: readonly SplitInput[];
  readonly expected: SplitExpectation;
};

/** An expense of a settlement case. */
export type SettlementExpense = {
  readonly type: string;
  readonly total: string;
  readonly currency?: string;
  readonly repeat?: number;
  readonly payers: readonly ParticipantAmount[];
  readonly shares: readonly ParticipantAmount[];
};

/** A transfer of a settlement plan: `from` pays `amount` to `to`. */
export type Transfer = {
  readonly from: string;
  readonly to: string;
  readonly amount: string;
};

/** A settlement plan: the balance of each participant and the transfers that settle them. */
export type Settlement = {
  readonly balances: readonly ParticipantAmount[];
  readonly transfers: readonly Transfer[];
};

/** The expected outcome of a settlement case. */
export type SettlementExpectation = Settlement | ExpectedError;

/** A case of `settlement.json`. */
export type SettlementCase = {
  readonly name: string;
  readonly description: string;
  readonly currency: string;
  readonly expenses: readonly SettlementExpense[];
  readonly expected: SettlementExpectation;
};

/** A fixture file: a description and its cases. */
export type FixtureDocument<Case> = {
  readonly description: string;
  readonly cases: readonly Case[];
};

/** Raised by the oracle when a case breaks a rule; `code` is the stable code a fixture expects. */
export class RuleViolation extends Error {
  /** Stable code of the broken rule, for example `split.invalid_total`. */
  readonly code: string;

  constructor(code: string) {
    super(`The case breaks the rule "${code}".`);
    this.name = "RuleViolation";
    this.code = code;
  }
}

/**
 * Runs an oracle step and turns a {@link RuleViolation} into the expected error it stands for.
 *
 * @throws Any other error, which is a bug of the oracle or a malformed case.
 */
export function outcomeOf<Expectation>(compute: () => Expectation): Expectation | ExpectedError {
  try {
    return compute();
  } catch (error) {
    if (error instanceof RuleViolation) {
      return { error: error.code };
    }

    throw error;
  }
}

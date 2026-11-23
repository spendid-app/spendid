import { describe, expect, test } from "bun:test";

import fixtureFile from "../../../fixtures/split.json" with { type: "json" };
import {
  computeShares,
  fromBigIntMinorUnits,
  MoneyError,
  type ShareInput,
  SPLIT_METHODS,
  SplitError,
} from "../../src/index";

/** One input of a fixture case, as written in `split.json`. */
type FixtureInput = {
  readonly participantId: string;
  readonly weight?: number;
  readonly basisPoints?: number;
  readonly amount?: string;
};

/** One expected share of a fixture case. */
type FixtureShare = {
  readonly participantId: string;
  readonly amount: string;
};

/** Expected outcome of a fixture case: the shares, or the stable code of an error. */
type FixtureExpectation = { readonly shares: readonly FixtureShare[] } | { readonly error: string };

/** One case of `split.json`; the format is documented in `packages/fixtures/README.md`. */
type FixtureCase = {
  readonly name: string;
  readonly description: string;
  readonly currency: string;
  readonly total: string;
  readonly method: string;
  readonly inputs: readonly FixtureInput[];
  readonly expected: FixtureExpectation;
};

/** The whole `split.json` file. */
type FixtureFile = {
  readonly description: string;
  readonly cases: readonly FixtureCase[];
};

const file: FixtureFile = fixtureFile;

function toShareInput(input: FixtureInput, currency: string): ShareInput {
  return {
    participantId: input.participantId,
    ...(input.weight === undefined ? {} : { weight: input.weight }),
    ...(input.basisPoints === undefined ? {} : { basisPoints: input.basisPoints }),
    ...(input.amount === undefined
      ? {}
      : { amount: fromBigIntMinorUnits(BigInt(input.amount), currency) }),
  };
}

function run(fixture: FixtureCase): FixtureExpectation {
  const method = SPLIT_METHODS.find((candidate) => candidate === fixture.method);

  if (method === undefined) {
    throw new Error(`The fixture "${fixture.name}" has an unknown method "${fixture.method}".`);
  }

  try {
    const total = fromBigIntMinorUnits(BigInt(fixture.total), fixture.currency);
    const inputs = fixture.inputs.map((input) => toShareInput(input, fixture.currency));
    const shares = computeShares(total, method, inputs);

    for (const { share } of shares) {
      expect(share.currency).toBe(fixture.currency);
    }

    return {
      shares: shares.map(({ participantId, share }) => ({
        participantId,
        amount: String(share.amount),
      })),
    };
  } catch (error) {
    if (error instanceof SplitError || error instanceof MoneyError) {
      return { error: error.code };
    }

    throw error;
  }
}

describe("split fixtures", () => {
  test("has cases with unique names", () => {
    const names = file.cases.map((fixture) => fixture.name);

    expect(names.length).toBeGreaterThanOrEqual(11);
    expect(new Set(names).size).toBe(names.length);
  });

  test.each(file.cases.map((fixture) => [fixture.name, fixture] as const))(
    "%s",
    (_name, fixture) => {
      expect(run(fixture)).toEqual(fixture.expected);
    },
  );

  test("expects shares that sum to the total", () => {
    for (const fixture of file.cases) {
      if ("shares" in fixture.expected) {
        const sum = fixture.expected.shares.reduce((acc, share) => acc + BigInt(share.amount), 0n);

        expect(sum).toBe(BigInt(fixture.total));
      }
    }
  });
});

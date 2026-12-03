import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { readSettlementDocument, readSplitDocument, readSyncScenario } from "../oracle/documents";
import type { SettlementCase, SplitCase } from "../oracle/fixtures";
import { FIXTURES_DIRECTORY, main, SYNC_FOLDER, syncScenarioPaths } from "../oracle/main";
import { compareRationals, floor, integer, rational, subtract } from "../oracle/rational";
import { settlementOracle } from "../oracle/settlement";
import { splitOracle } from "../oracle/split";
import { compareUuids, uuidBytes } from "../oracle/uuid";

const A = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a01";
const B = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a02";
const C = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a03";

const PENDING = { error: "oracle.pending" };

const SPLIT_CASES: readonly SplitCase[] = readSplitDocument(join(FIXTURES_DIRECTORY, "split.json")).cases;

const SETTLEMENT_CASES: readonly SettlementCase[] = readSettlementDocument(
  join(FIXTURES_DIRECTORY, "settlement.json"),
).cases;

function splitCase(fields: Pick<SplitCase, "total" | "method" | "inputs">): SplitCase {
  return {
    name: "hand-computed",
    description: "A case computed by hand.",
    currency: "EUR",
    expected: PENDING,
    ...fields,
  };
}

function settlementCase(expenses: SettlementCase["expenses"]): SettlementCase {
  return {
    name: "hand-computed",
    description: "A case computed by hand.",
    currency: "EUR",
    expenses,
    expected: PENDING,
  };
}

describe("rational", () => {
  test("keeps a fraction in lowest terms with a positive denominator", () => {
    expect(rational(6n, -4n)).toEqual({
      numerator: -3n,
      denominator: 2n,
    });
    expect(rational(0n, 5n)).toEqual({
      numerator: 0n,
      denominator: 1n,
    });
  });

  test("rejects a zero denominator", () => {
    expect(() => rational(1n, 0n)).toThrow(RangeError);
  });

  test("floors towards negative infinity", () => {
    expect(floor(rational(7n, 2n))).toBe(3n);
    expect(floor(rational(-7n, 2n))).toBe(-4n);
    expect(floor(rational(-6n, 2n))).toBe(-3n);
    expect(floor(integer(0n))).toBe(0n);
  });

  test("subtracts and compares exactly", () => {
    expect(subtract(rational(1n, 2n), rational(1n, 3n))).toEqual(rational(1n, 6n));
    expect(compareRationals(rational(1n, 3n), rational(1n, 2n))).toBe(-1);
    expect(compareRationals(rational(2n, 4n), rational(1n, 2n))).toBe(0);
    expect(compareRationals(rational(2n, 3n), rational(1n, 2n))).toBe(1);
  });
});

describe("uuid", () => {
  test("reads the 16 bytes of a canonical UUID", () => {
    expect([...uuidBytes("00010203-0405-0607-0809-0a0b0c0d0eff")]).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 255,
    ]);
  });

  test("rejects an identifier that is not in lowercase canonical form", () => {
    expect(() => uuidBytes("0193A8C2-5E10-7CC1-9A3E-4F2B8D6E1A01")).toThrow(RangeError);
    expect(() => compareUuids("not-a-uuid", A)).toThrow(RangeError);
  });

  test("orders by bytes: digits before letters, then by value", () => {
    const sorted = [
      "0193a8c2-5e10-7cc1-9a3e-000000000010",
      "0193a8c2-5e10-7cc1-9a3e-00000000000a",
      "0193a8c2-5e10-7cc1-9a3e-000000000009",
    ].toSorted(compareUuids);

    expect(sorted).toEqual([
      "0193a8c2-5e10-7cc1-9a3e-000000000009",
      "0193a8c2-5e10-7cc1-9a3e-00000000000a",
      "0193a8c2-5e10-7cc1-9a3e-000000000010",
    ]);
    expect(compareUuids(A, A)).toBe(0);
  });
});

describe("split oracle", () => {
  test("gives the extra cent of an even split to the smallest identifier", () => {
    const fixture = splitCase({
      total: "1000",
      method: "even",
      inputs: [{ participantId: C }, { participantId: A }, { participantId: B }],
    });

    expect(splitOracle(fixture)).toEqual({
      shares: [
        {
          participantId: A,
          amount: "334",
        },
        {
          participantId: B,
          amount: "333",
        },
        {
          participantId: C,
          amount: "333",
        },
      ],
    });
  });

  test("gives the leftover units to the largest fractional parts first", () => {
    // 100 × 3/6 = 50, 100 × 2/6 = 33 + 1/3 and 100 × 1/6 = 16 + 2/3: the one unit left goes to the fraction 2/3.
    const fixture = splitCase({
      total: "100",
      method: "shares",
      inputs: [
        {
          participantId: A,
          weight: 3,
        },
        {
          participantId: B,
          weight: 2,
        },
        {
          participantId: C,
          weight: 1,
        },
      ],
    });

    expect(splitOracle(fixture)).toEqual({
      shares: [
        {
          participantId: A,
          amount: "50",
        },
        {
          participantId: B,
          amount: "33",
        },
        {
          participantId: C,
          amount: "17",
        },
      ],
    });
  });

  test("reports the first broken rule as an error code", () => {
    expect(
      splitOracle(
        splitCase({
          total: "0",
          method: "even",
          inputs: [],
        }),
      ),
    ).toEqual({
      error: "split.invalid_total",
    });
    expect(
      splitOracle(
        splitCase({
          total: "1000",
          method: "random",
          inputs: [{ participantId: A }],
        }),
      ),
    ).toEqual({
      error: "split.unknown_method",
    });
    expect(
      splitOracle(
        splitCase({
          total: "1000",
          method: "shares",
          inputs: [{ participantId: A }],
        }),
      ),
    ).toEqual({
      error: "split.missing_value",
    });
    expect(
      splitOracle(
        splitCase({
          total: "1000",
          method: "even",
          inputs: [{ participantId: "a" }],
        }),
      ),
    ).toEqual({
      error: "split.invalid_participant_id",
    });
    expect(
      splitOracle(
        splitCase({
          total: "1000000000001",
          method: "even",
          inputs: [{ participantId: A }],
        }),
      ),
    ).toEqual({ error: "money.amount_overflow" });
  });

  test.each(SPLIT_CASES.map((fixture) => [fixture.name, fixture] as const))(
    "agrees with split.json on %s",
    (_name, fixture) => {
      expect(splitOracle(fixture)).toEqual(fixture.expected);
    },
  );
});

describe("settlement oracle", () => {
  test("settles the largest debtor with the largest creditor first", () => {
    const fixture = settlementCase([
      {
        type: "expense",
        total: "900",
        payers: [
          {
            participantId: A,
            amount: "600",
          },
          {
            participantId: B,
            amount: "300",
          },
        ],
        shares: [
          {
            participantId: A,
            amount: "100",
          },
          {
            participantId: B,
            amount: "100",
          },
          {
            participantId: C,
            amount: "700",
          },
        ],
      },
    ]);

    expect(settlementOracle(fixture)).toEqual({
      balances: [
        {
          participantId: A,
          amount: "500",
        },
        {
          participantId: B,
          amount: "200",
        },
        {
          participantId: C,
          amount: "-700",
        },
      ],
      transfers: [
        {
          from: C,
          to: A,
          amount: "500",
        },
        {
          from: C,
          to: B,
          amount: "200",
        },
      ],
    });
  });

  test("counts an expense as many times as it is repeated", () => {
    const fixture = settlementCase([
      {
        type: "reimbursement",
        total: "100",
        repeat: 3,
        payers: [
          {
            participantId: B,
            amount: "100",
          },
        ],
        shares: [
          {
            participantId: A,
            amount: "100",
          },
        ],
      },
    ]);

    expect(settlementOracle(fixture)).toEqual({
      balances: [
        {
          participantId: A,
          amount: "-300",
        },
        {
          participantId: B,
          amount: "300",
        },
      ],
      transfers: [
        {
          from: A,
          to: B,
          amount: "300",
        },
      ],
    });
  });

  test("rejects an unknown expense type and an invalid identifier", () => {
    const expense = {
      type: "gift",
      total: "100",
      payers: [
        {
          participantId: A,
          amount: "100",
        },
      ],
      shares: [
        {
          participantId: "a",
          amount: "100",
        },
      ],
    };

    expect(settlementOracle(settlementCase([expense]))).toEqual({ error: "balance.unknown_expense_type" });
    expect(
      settlementOracle(
        settlementCase([
          {
            ...expense,
            type: "expense",
          },
        ]),
      ),
    ).toEqual({ error: "split.invalid_participant_id" });
  });

  test.each(SETTLEMENT_CASES.map((fixture) => [fixture.name, fixture] as const))(
    "agrees with settlement.json on %s",
    (_name, fixture) => {
      expect(settlementOracle(fixture)).toEqual(fixture.expected);
    },
  );
});

function withPendingFirstSplitCase(directory: string): void {
  const path = join(directory, "split.json");
  const document = readSplitDocument(path);
  const [first, ...others] = document.cases;
  const changed = {
    ...document,
    cases: [
      {
        ...first,
        expected: PENDING,
      },
      ...others,
    ],
  };

  writeFileSync(path, `${JSON.stringify(changed, null, 2)}\n`);
}

describe("oracle command", () => {
  const directories: string[] = [];

  afterEach(() => {
    mock.restore();

    for (const directory of directories.splice(0)) {
      rmSync(directory, {
        recursive: true,
        force: true,
      });
    }
  });

  function copyOfFixtures(): string {
    const directory = mkdtempSync(join(tmpdir(), "spendid-oracle-"));

    directories.push(directory);

    for (const file of ["split.json", "settlement.json"]) {
      copyFileSync(join(FIXTURES_DIRECTORY, file), join(directory, file));
    }

    cpSync(join(FIXTURES_DIRECTORY, SYNC_FOLDER), join(directory, SYNC_FOLDER), { recursive: true });

    return directory;
  }

  test("succeeds when every case agrees with the oracle", () => {
    spyOn(process.stdout, "write").mockImplementation(() => true);

    expect(main([], copyOfFixtures())).toBe(0);
  });

  test("fails on a case that disagrees, and --write restores the committed file byte for byte", () => {
    spyOn(process.stdout, "write").mockImplementation(() => true);
    spyOn(process.stderr, "write").mockImplementation(() => true);

    const directory = copyOfFixtures();

    withPendingFirstSplitCase(directory);

    expect(main([], directory)).toBe(1);
    expect(main(["--write"], directory)).toBe(0);
    expect(readFileSync(join(directory, "split.json"), "utf8")).toBe(
      readFileSync(join(FIXTURES_DIRECTORY, "split.json"), "utf8"),
    );
  });

  test("fails on a scenario that disagrees, and --write restores the committed scenario byte for byte", () => {
    spyOn(process.stdout, "write").mockImplementation(() => true);
    spyOn(process.stderr, "write").mockImplementation(() => true);

    const directory = copyOfFixtures();
    const [path] = syncScenarioPaths(directory);

    if (path === undefined) {
      throw new Error("The copy of the fixtures has no scenario.");
    }

    const scenario = readSyncScenario(path);

    writeFileSync(
      path,
      JSON.stringify({
        ...scenario,
        expected: {
          ...scenario.expected,
          pulls: [],
        },
      }),
    );

    expect(main([], directory)).toBe(1);
    expect(main(["--write"], directory)).toBe(0);
    expect(readFileSync(path, "utf8")).toBe(
      readFileSync(join(FIXTURES_DIRECTORY, SYNC_FOLDER, basename(path)), "utf8"),
    );
  });

  test("refuses a file that does not match its schema", () => {
    const directory = copyOfFixtures();

    writeFileSync(join(directory, "split.json"), JSON.stringify({ description: "No cases." }));

    expect(() => main([], directory)).toThrow(/does not match its schema/u);
  });
});

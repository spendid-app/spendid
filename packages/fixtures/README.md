# fixtures

JSON test cases shared by `core` (TypeScript) and `core_dart` (Dart). From phase 5, both implementations run every case and must give the same results; until then `core_dart` only loads and validates every file (`packages/core_dart/test/fixtures_test.dart`) and lists the cases it skips. A new algorithm case is added here first, then both implementations pass it (`docs/dev/plan/tests.md`).

The files are data; the package `@spendid/fixtures` only holds their JSON Schemas, the oracle that computes their expected values, and the tests of both. Nothing imports it.

## Schemas

Each data file has a JSON Schema (dialect 2020-12) in `schemas/`: `split.json` is validated by `schemas/split.schema.json`, and so on. A schema checks the shape of a file (fields, types, formats, the fields each split method allows), not the business rules: the fixtures hold invalid inputs on purpose, and their expected errors are checked by the runners.

`bun run --filter @spendid/fixtures test` checks that every data file has a schema and matches it, and that malformed cases are rejected. Every `*.json` file of the package folder is a data file. A new data file comes with its schema, and a new rule of the format with a malformed case in `tests/schemas.test.ts`.

The oracle command reads `split.json` and `settlement.json` through these schemas (`oracle/documents.ts`) and refuses a file that does not match, instead of trusting its shape.

## Rules for every file

- Language-neutral: amounts are decimal **strings** of minor units (`"1000"` for 10.00 EUR), never JSON numbers, so that values beyond 2^53 survive every JSON parser. Small bounded integers (weights, basis points) are JSON numbers.
- Identifiers are UUID strings in lowercase canonical form.
- An expected error is given by its stable code (`split.weight_out_of_range`, `money.amount_overflow`…), never by its message.
- Each case has a unique kebab-case `name` and a short `description` of what it proves.
- Each error code a file can express has a case that breaks only that rule; cases named `…-before-…` (and `first-expense-fault-wins`) break two rules at once to pin the validation order: the first rule checked wins.
- Expected values come from the independent oracle (see below), never from the implementation under test.
- The runners of `core` list the exact names of the cases of each file, in file order: a case added, removed or renamed is a change of that list too.

## Oracle

`oracle/` computes the expected outcome of every case with a different algorithm from `core`, deliberately in TypeScript so that it runs with the rest of the tests and needs no other toolchain. It never imports `core`, only the limits of `@spendid/shared`, and follows the rules of the JSDoc of `computeShares` and `computeBalances` with its own code:

- shares are exact fractions over `bigint` (`total × weight / Σ weights`), floored, the leftover units going to the largest fractional parts;
- ties are broken on the 16 bytes parsed from each UUID, not on the strings;
- known currencies come from the platform (`Intl.supportedValuesOf`), not from the table of `core`, so an unknown currency is tested with a code in neither list (`ZZZ`);
- the settlement plan sorts every remaining creditor and debtor at each step.

Commands, from the repository root:

```sh
bun run fixtures:oracle          # compare every case with the oracle, exit 1 on a difference
bun run fixtures:oracle --write  # replace the expected outcome of every case that differs
bun run --filter @spendid/fixtures test  # the oracle tests, including its agreement with every case
```

To add a case: write its inputs with any valid `expected` (for example `{ "error": "oracle.pending" }`), run `bun run fixtures:oracle --write`, check the computed outcome by hand in the diff, then add its name to the list of the matching runner (`packages/core/tests/*/fixtures.test.ts`).

## `split.json`

Expense splits (`computeShares` in `packages/core/src/splits/split.ts`).

```jsonc
{
  "description": "…",
  "cases": [
    {
      "name": "even-ten-euros-three-ways",
      "description": "…",
      "currency": "EUR", // ISO 4217 code of the total and of every amount of the case
      "total": "1000", // minor units, decimal string
      "method": "even", // even | shares | percentages | amounts
      "inputs": [
        // in the order given to the function
        { "participantId": "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a02" }, // even: no other field
        { "participantId": "…", "weight": 2 }, // shares: integer
        { "participantId": "…", "basisPoints": 3333 }, // percentages: integer
        { "participantId": "…", "amount": "600" }, // amounts: minor units, decimal string
      ],
      // either the shares, sorted by participant identifier (smallest first)…
      "expected": { "shares": [{ "participantId": "…", "amount": "334" }] },
      // …or the stable code of the expected error
      // "expected": { "error": "split.weight_out_of_range" }
    },
  ],
}
```

A runner builds the total and the input amounts as money values of the case currency, calls the split function and compares either the shares (identifiers, amounts and order) or the `code` of the error raised, whether it comes from building a money value or from the split.

Differences with the starting list of the plan (`docs/dev/plan/hard-problems.md`, 11 cases):

- `total-2-pow-53-minus-1` expects `money.amount_overflow`: an amount is capped at 10^12 minor units, so this total cannot be built. `percentages-beyond-2-pow-53` covers the case that breaks floating-point arithmetic within the limits.
- `percentages-beyond-2-pow-53`, `fewer-units-than-participants`, `duplicate-participant` and `zero-total` pin behaviors both implementations must share.

## `settlement.json`

Balances and settlement plans (`computeBalances` in `packages/core/src/balances/balances.ts`, then `computeSettlementPlan` in `packages/core/src/balances/settlement.ts`).

```jsonc
{
  "description": "…",
  "cases": [
    {
      "name": "multiple-payers",
      "description": "…",
      "currency": "EUR", // ISO 4217 code of the group
      "expenses": [
        // in the order given to the function
        {
          "type": "expense", // expense | reimbursement
          "total": "1000", // minor units, decimal string
          "currency": "USD", // optional: currency of every amount of this expense, the case currency by default
          "repeat": 9009, // optional: the expense is given this many times in a row, 1 by default
          "payers": [{ "participantId": "…", "amount": "600" }], // in input order
          "shares": [{ "participantId": "…", "amount": "250" }], // computed shares, in input order
        },
      ],
      // either the balances, sorted by participant identifier (smallest first), and the transfers in plan order…
      "expected": {
        "balances": [{ "participantId": "…", "amount": "350" }], // every participant of an expense, zeros included
        "transfers": [{ "from": "…", "to": "…", "amount": "250" }], // from pays amount to to
      },
      // …or the stable code of the expected error
      // "expected": { "error": "balance.payers_sum_mismatch" }
    },
  ],
}
```

A reimbursement is an expense of type `reimbursement` with exactly one payer, who pays the money back, and exactly one share, the payee who receives it. Balances and transfer amounts can exceed both 10^12 and 2^53.

A runner builds every amount as a money value of the expense currency, gives each expense `repeat` times, computes the balances in the case currency, then the plan from those balances, and compares either both (identifiers, amounts and order) or the `code` of the error raised, whether it comes from building a money value or from the balances.

Notes:

- `balance-beyond-2-pow-53` uses `repeat` so that 9009 expenses fit in a few lines.
- The checks of the settlement plan's own input (`balance.duplicate_balance`, `balance.sum_not_zero`) never fail on balances computed from expenses; unit tests cover them.

## `currencies.json`

The ISO 4217 currencies that have a minor unit, mapped to their exponent (the number of digits after the decimal point: 0 for JPY, 2 for EUR, 3 for KWD, 4 for CLF).

```jsonc
{
  "description": "…",
  "source": "…", // the official list and the codes left out
  "published": "2026-09-17", // publication date of the official list this table matches
  "retrieved": "2026-11-23", // date of the last comparison
  "currencies": { "EUR": 2, "JPY": 0 },
}
```

`bun run check:currencies` compares this file with the list published by the SIX Group and runs weekly in CI. `core` keeps the same table as a TypeScript constant (`packages/core/src/money/currencies.ts`) and a test fails when the two differ; `core_dart` reads this file. When the list changes, update both, and the two dates here.

## `bounds.json`

The limits of the money algorithms, copied from `@spendid/shared` (`packages/shared/src/constants/limits.ts`) for `core_dart`: the largest amount (`maxAmountMinor`), the inclusive bounds of a share weight (`shareWeight`) and of a percentage in basis points (`basisPoints`), the total of a percentages split (`percentagesTotalBasisPoints`) and the split methods (`splitMethods`). They are small integers, so JSON numbers. A test of `shared` fails when the file and the TypeScript constants differ.

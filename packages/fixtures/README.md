# fixtures

JSON test cases shared by `core` (TypeScript) and `core_dart` (Dart). Both implementations run every case and must give the same results. A new algorithm case is added here first, then both implementations pass it (`docs/dev/plan/tests.md`).

This folder holds data only: it has no `package.json` and nothing imports it as a package. The JSON schema that validates these files and the CI cross-validation come with P0-07 (#17).

## Rules for every file

- Language-neutral: amounts are decimal **strings** of minor units (`"1000"` for 10.00 EUR), never JSON numbers, so that values beyond 2^53 survive every JSON parser. Small bounded integers (weights, basis points) are JSON numbers.
- Identifiers are UUID strings in lowercase canonical form.
- An expected error is given by its stable code (`split.weight_out_of_range`, `money.amount_overflow`…), never by its message.
- Each case has a unique kebab-case `name` and a short `description` of what it proves.
- Expected values come from an independent oracle, never from the implementation under test.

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

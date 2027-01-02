# fixtures

JSON test cases shared by `core` (TypeScript) and `core_dart` (Dart). From the Basic Android app phase, both implementations run every case and must give the same results; until then `core_dart` only loads and validates every file (`packages/core_dart/test/fixtures_test.dart`) and lists the cases it skips. A new algorithm case is added here first, then both implementations pass it (`docs/dev/plan/tests.md`).

The files are data; the package `@spendid/fixtures` holds their JSON Schemas, the oracle that computes their expected values, and the tests of both. It also exposes the validating readers `splitDocuments()`, `settlementDocuments()` and `syncScenarios()`, with the types of the cases, to the tests of `core` and `server`, which declare them as a development dependency.

## Schemas

Each data file has a JSON Schema (dialect 2020-12) in `schemas/`: `split.json` is validated by `schemas/split.schema.json`, and so on. A schema checks the shape of a file (fields, types, formats, the fields each split method allows), not the business rules: the fixtures hold invalid inputs on purpose, and their expected errors are checked by the runners.

`bun run --filter @spendid/fixtures test` checks that every data file has a schema and matches it, and that malformed cases are rejected. Every `*.json` file of the package folder is a data file, and so is every file of `sync/`, which `schemas/sync.schema.json` validates. A new data file comes with its schema, and a new rule of the format with a malformed case in `tests/schemas.test.ts`.

The oracle command reads `split.json`, `settlement.json` and the scenarios of `sync/` through these schemas (`oracle/documents.ts`) and refuses a file that does not match, instead of trusting its shape.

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

The synchronization scenarios have an oracle of their own (`oracle/sync.ts`), a model of the server of one group and of each client, described in [`sync/`](#sync).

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
  "withdrawn": {}, // codes ISO 4217 withdrew, with their exponents
}
```

`bun run check:currencies` compares this file with the list published by the SIX Group and runs weekly in CI. `core` keeps the same table as a TypeScript constant (`packages/core/src/money/currencies.ts`) and a test fails when the two differ; `core_dart` reads this file. When the list changes, update both, and the two dates here.

A code that ISO 4217 withdraws moves from `currencies` to `withdrawn`, with its exponent, and is never removed: groups already in it keep working, no new group takes it. The list starts empty; codes withdrawn before the first release are not added.

## `bounds.json`

The limits of the money algorithms, copied from `@spendid/shared` (`packages/shared/src/constants/limits.ts`) for `core_dart`: the largest amount (`maxAmountMinor`), the inclusive bounds of a share weight (`shareWeight`) and of a percentage in basis points (`basisPoints`), the total of a percentages split (`percentagesTotalBasisPoints`) and the split methods (`splitMethods`). They are small integers, so JSON numbers. A test of `shared` fails when the file and the TypeScript constants differ.

## `sync/`

Synchronization scenarios (`docs/dev/plan/synchronization.md`): several simulated clients play the protocol against a real server, with network cuts, resends, conflicts, a cursor below `min_valid_seq` and a backup restore. One file per scenario, named after it. The TypeScript player (`packages/server/tests/support/sync-player.ts`) plays each one on PostgreSQL and SQLite; the Dart player comes with `core_dart` in the Basic Android app phase, which leaves this folder aside until then.

```jsonc
{
  "name": "replay-of-a-batch", // the name of the file
  "description": "…",
  "currency": "EUR", // currency of the group and of every amount
  "accounts": [{ "name": "Owner" }, { "name": "Member" }], // the first one creates the group
  "clients": [
    { "name": "owner-phone", "account": "Owner", "pageSize": 2 }, // pageSize: entries per page of the changes, 500 by default
  ],
  "steps": [
    // in order, each with an "action"
    {
      "action": "write",
      "client": "owner-phone",
      "mutationId": "…",
      "mutation": { "type": "participant.upsert", "entityId": "…", "name": "Ann" },
    },
    { "action": "push", "client": "owner-phone", "network": "response-lost" }, // network: optional, or "request-lost"
    { "action": "pull", "client": "owner-phone", "cutAfterPages": 1 }, // cutAfterPages: optional
    { "action": "sync", "client": "owner-phone" },
    { "action": "resolve", "client": "owner-phone", "mutationId": "…", "choice": "keep-mine" }, // or "take-server"
    { "action": "join", "account": "Member", "participantId": "…" },
    { "action": "upload-photo", "client": "owner-phone", "expenseId": "…" },
    { "action": "backup" }, // also "restore" and "raise-min-valid-seq"
  ],
  "expected": {
    "batches": [
      {
        "client": "owner-phone",
        "results": [{ "mutationId": "…", "status": "applied", "code": null, "rev": 1, "replayed": false }],
      },
    ],
    "pulls": [{ "client": "owner-phone", "resetRequired": false }],
    "participants": [{ "id": "…", "name": "Ann", "archived": false, "linked": false }], // those the scenario creates
    "expenses": [
      // live ones; categoryId: null without a category
      { "id": "…", "rev": 2, "title": "…", "categoryId": "…", "shares": [{ "participantId": "…", "amount": "3500" }] },
    ],
    "balances": [{ "participantId": "…", "amount": "500" }],
    "transfers": [{ "from": "…", "to": "…", "amount": "500" }],
  },
}
```

A mutation is `participant.upsert` (`entityId`, `name`, optional `archived`), `category.upsert` (`entityId`, `name`), `category.delete` (`entityId`), `expense.upsert` (`entityId`, `expense`: `type`, `title`, `date`, `amount`, `splitMethod`, `payers`, the split inputs in `shares`, as in `split.json`, and an optional `categoryId`) or `expense.delete` (`entityId`). A client plays the protocol as the web and mobile clients do:

- `write` puts the mutation at the end of the outbox, pending, with the revision of the entity the client holds as `baseRev` (none for an entity it does not hold), and the last log number it applied as `baseSeq` for the creation of a reimbursement. A deletion needs an entity the client holds or has a mutation of. The outbox never predicts a `baseRev`: a mutation queued behind another one of its entity gets the revision returned for that one, is folded into it when it is in conflict (fields combined, the later one wins, a delete replaces the change; a `possible_duplicate` creation that a delete replaces leaves the outbox), is rejected with it when it is a refused creation, and takes its `baseRev` when it is a rejected change.
- `push` sends one batch of the pending mutations, 50 at most in creation order, which become inflight, and ends it before the second mutation of an entity. `request-lost`: the server sees nothing; `response-lost`: the server applies the batch and the client never reads the results; either way they are pending again. Otherwise an applied mutation is acknowledged until a pull reaches its log row, a conflict waits for `resolve`, and a rejected one leaves the outbox.
- `pull` loads the snapshot the first time, then catches up with the changes after its last entry (`since` and `sinceEntryId`), and loads the snapshot again when the server answers `resetRequired`. `cutAfterPages` cuts the catch-up after that many pages, before the last one, and the client keeps nothing of it. A client derives `Participant.linked` from its memberships, shows an expense without a category when it does not hold the one the expense names, and drops the photos of an expense it removes.
- `sync` pushes until nothing is pending, then pulls. `resolve` with `keep-mine` sends the mutation again on the revision of the conflict, or on the log number of the conflict for a possible duplicate, never on the last one the client applied; `take-server` drops it.
- `join` makes an account a member that claims a participant; `upload-photo` stores a receipt photo of a live expense, outside the outbox; `backup` and `restore` save and bring back every row of the group; `raise-min-valid-seq` sets `min_valid_seq` to the last log number.

The participant of the account that creates the group has an identifier the server chooses, so no expense of a scenario uses it, and its name, the name of the account, is taken. The group also starts with the default categories of the server, which the oracle does not know: a scenario names its own categories otherwise. A scenario ends when every outbox holds only acknowledged mutations, and every client has pulled after the last write it must see.

`expected` holds every batch the server received with its results (without their log numbers), every pull with whether the server required a reset, then what the server holds at the end: the participants the scenario created, sorted by identifier, the live expenses, sorted by identifier, with the shares of the split oracle, then the balances and transfers of the settlement oracle. The oracle computes them with a model of the server and of each client: positions count the log rows written after the creation of the group, one per change, join and photo; each row gets a token of its own, which a restore takes away with the row, as the server gives each one a random `entryId`; a client must reset when its position is below `min_valid_seq` or the log no longer holds its last row.

The player (`packages/server/tests/sync/sync-fixtures.test.ts`) plays every file of this folder, each on a new database of each engine. It checks that the server answers every batch and pull as expected and holds the expected participants, expenses, balances and transfers, that every client converges to the state of the server, that no write is lost (no outbox keeps a mutation to send or decide, every mutation got an answer, and the server still holds every result it answered), and that sending every stored mutation again changes nothing. To add a scenario: write its steps with an empty `expected` (every list empty), run `bun run fixtures:oracle --write`, then check the outcome by hand in the diff.

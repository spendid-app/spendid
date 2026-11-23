# AGENTS.md of `@spendid/core`

Complements the root `AGENTS.md` without repeating it.

- Content: pure business algorithms imported by the server and the web client: `src/money/` (ISO 4217 currencies, `Money`, operations, neutral formatting, errors), `src/splits/` (shares of an expense by largest remainder, `computeShares`) and `src/balances/` (balances of a group from its expenses, `computeBalances`, and the greedy settlement plan, `computeSettlementPlan`).
- Pure TypeScript, no I/O, no `Intl`: localized formatting belongs to the clients. The only runtime dependency is `@spendid/shared`: limits (`MAX_AMOUNT_MINOR`, weight and basis point bounds) and `SPLIT_METHODS` are imported from there, never redeclared here.
- Amounts are integers in minor units. Any product or running total that may exceed 2^53 is computed in `bigint` (`toBigIntMinorUnits`, `fromBigIntMinorUnits`). Balances and transfers are `bigint`, not `Money`: they can exceed the 10^12 cap and 2^53.
- `core_dart` reimplements the same API: keep it plain functions over frozen objects, without type tricks, and update both sides with `fixtures/`. The JSDoc of `computeShares` is the specification of the split algorithm and of its validation order: change it together with the code and `packages/fixtures/split.json`. The same goes for `computeBalances`, `computeSettlementPlan` and `packages/fixtures/settlement.json`.
- Expected values in `packages/fixtures/` come from an independent oracle (exact rationals, another language), never from the code under test.
- The ISO 4217 table is compared with the official SIX list by `bun run check:currencies`, run weekly by `.github/workflows/currencies.yml`: on a difference, update `CURRENCY_EXPONENTS` in `src/money/currencies.ts` and its JSDoc (edition and retrieval dates).
- Errors extend the base class of their module (`MoneyError`, `SplitError`, `BalanceError`) and carry a stable `code`; messages are full sentences ending with a period. A module reuses the errors of another rather than duplicating them (a split raises `CurrencyMismatchError`; the balances check totals, identifiers and shares with the split errors).
- Single entry point: `src/index.ts`. Every export is documented (JSDoc) and used (knip).
- Tests in `tests/`, run with `bun run --filter @spendid/core test`: unit tests per operation, fast-check properties for every law, and every case of the shared fixtures.

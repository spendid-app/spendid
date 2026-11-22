# 0003. One currency per group, integer amounts

- Status: accepted
- Date: 2026-11-23
- Issue: #12

## Context

Balances and settlement plans must be exact to the cent and identical on the server, in TypeScript and in Dart. Floating-point numbers and currency conversion (rates, dates, rounding) would make that impossible to guarantee. Currency conversion is out of scope (`docs/dev/plan/README.md`).

## Decision

A group has a single currency, chosen at creation and locked once the group has expenses. Every amount is an integer in minor units of that currency (`amount` in the database, `amountMinor` in the API), with no conversion. Exponents come from ISO 4217. Remainders are split with the largest remainder rule, ties broken by identifier.

## Consequences

- No floating point in money code; rounding is deterministic and testable on shared fixtures.
- A trip with several currencies is entered in a single one: the user converts by hand.
- Adding conversion later requires a new ADR and a change to the model.

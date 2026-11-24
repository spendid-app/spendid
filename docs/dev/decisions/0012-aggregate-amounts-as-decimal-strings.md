# 0012. Balances and transfers are decimal strings in the API

- Status: accepted
- Date: 2026-11-24
- Issue: #16

## Context

The plan ([data-api](../plan/data-api.md)) types `balanceMinor` and the amount of a transfer as `MinorUnits`, a 64-bit integer capped at 10^12. A balance is the sum of up to 10,000 expenses of up to 10^12 minor units, so it can reach 10^16, and a transfer can be as large as a balance: both exceed 2^53, the largest integer a JSON number carries exactly in JavaScript. The web client would silently round them.

Rejected options:

- Keeping JSON numbers and relying on clients that parse 64-bit integers: the web client uses `JSON.parse`, which has no such mode.
- Capping balances at 2^53: the cap would reject valid groups instead of fixing the representation.

## Decision

`balanceMinor` is a `SignedAggregateMinorUnits` and the amount of a transfer is an `AggregateMinorUnits`: decimal strings in the OpenAPI contract, as `bigint` in `core`. Amounts of a single expense stay `MinorUnits` numbers, because they never exceed 10^12.

## Consequences

- The generated clients (web and Dart) expose these fields as strings: a client that needs arithmetic converts them with `BigInt` (web) or `BigInt.parse` (Dart). Dart's 64-bit `int` would also hold them, but the wire type is the same for both clients.
- The server serializes these values from `bigint`; the schemas validate them with the patterns of the contract.
- Any new field that aggregates amounts across expenses uses these two types.

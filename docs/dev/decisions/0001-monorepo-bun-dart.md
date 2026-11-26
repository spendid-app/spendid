# 0001. Monorepo with Bun and Dart workspaces

- Status: accepted
- Date: 2026-11-23
- Issue: #12

## Context

spendid has a server, a web client and a mobile app. The server and the web client share TypeScript code; the mobile app is Flutter (Dart), which cannot import TypeScript. The plan (`monorepo.md`, `stack.md`) fixes the repository layout. Separate repositories would make API changes and shared fixtures hard to ship together.

## Decision

A single repository, two toolchains: Bun and its workspaces (`packages/*`) for all TypeScript, pub workspaces for the Dart packages (`core_dart`, `client_dart`, `mobile`). The two worlds meet only through OpenAPI (`openapi.json`, from which the TypeScript and Dart clients are generated) and through shared JSON test sets (`fixtures/`).

The money algorithms (splits, balances, settlement plan) exist as two deliberate implementations, `core` (TypeScript) and `core_dart`, because the mobile app computes offline. They agree only through `fixtures/`.

The rule "a fixture passes on both sides" applies from phase 5, when `core_dart` implements the algorithms. Until then `core_dart` only loads and validates every fixture file and marks their cases as skipped, so what remains to implement is visible. The data both sides need (the ISO 4217 table and the bounds of the money algorithms) is already shared as JSON in `packages/fixtures`, so phase 5 starts from one source and not two hand-kept copies.

## Consequences

- An API change and its clients, or a business rule and its fixtures, ship in the same PR.
- CI fails if a generated client is out of date. From phase 5 it also fails if a fixture is only passed on one side; until then the `core_dart` test lists the skipped cases.
- Two toolchains to install and maintain (Bun and Dart), each with its own test runner.
- The duplication of `core` and `core_dart` is accepted; the server remains the source of truth for stored values (see [0002](0002-server-source-of-truth-journal.md)).

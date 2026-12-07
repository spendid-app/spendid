# 0041. Responses evolve without breaking older clients

- Status: accepted
- Date: 2026-12-07
- Issue: #200

## Context

A server must accept the mobile app of the previous minor version ([operations](../plan/operations.md#updates-and-compatibility)), but that rule only covered requests. Both generated clients rejected any response that a later server could send: a new value of an enum (an error or rejection code, an entity kind of the log, a split method, a push provider), or a length or amount above today's bounds. The review of phase 1 (#199, finding A1) reproduced it: an older app would stop synchronizing, or fail to read `GET /v1/server`, the one route that tells it to update.

Rejected options:

- Validate no response at all in the TypeScript client: its types would still claim closed enums, and nothing would check the shape of a response.
- Describe open enums in the document itself (`anyOf` of the enum and a string): both generators then produce unions that are harder to use, and the document no longer says which values the server sends.
- Post-process the generated files: they must stay the output of their generator.
- Make each entry of the changes a union tagged by its entity kind: it changes the shape of the route, and a client decodes the state of an entry by its kind anyway.

## Decision

- Requests stay strict: the server validates them as before, and the generated clients keep every check on a schema that only requests use.
- A response may evolve: a new field, a new value of an enum, a looser length or range. The generated clients read it:
  - The TypeScript client (`packages/client/generation.ts`) configures the resolvers of hey-api for every schema that a response holds (`response-schemas.ts` lists them from the document): a response enum also admits any other value of its type, in the zod schemas (`z.enum([...]).or(z.string())`) and in the types (`'a' | 'b' | (string & {})`), and its lengths, ranges and numbers of items are not checked. Formats and patterns stay. A schema that a request also uses, such as an amount, a payer or the group export, is read as a response.
  - The Dart client (`swagger_parser.yaml`) sets `unknown_enum_values: preserve`, which decodes an unknown value to a `…Unknown` variant that keeps it, and `unmatched_union_values: preserve`, which decodes the untagged state of an entry (`ChangeData`) or of a conflict (`MutationResultCurrent`) to an unknown variant instead of failing. swagger_parser applies the first option to every enum; the Dart client never validated requests. Its plain models check no length or range; only the matchers of the untagged unions do, so a client decodes such a state by the entity kind of its entry, with the model of that kind (`Expense.fromJson(change.data.toJson())`), never through the `hasExpense` and `asExpense` accessors.
- A value that changes how an app applies what it reads, an entity kind of the log or a split method, is gated by the version of the app. `VALUE_INTRODUCTIONS` (`packages/server/src/services/client-compatibility.ts`) gives each one the version of the apps that first knows it, `null` for the values of the first release. The middleware of `x-spendid-client` turns the version into the values the app knows (`c.var.knownValues`; every value without the header, as for the web client, which the server itself serves). For an older app:
  - the changes leave out the entries of an entity kind it does not know, which it could not apply; their numbers still advance `nextSeq`;
  - the changes, the snapshot and the conflicts of the mutations write an expense split by a method it does not know as split by `amounts`, each share entered as its amount: the shares the server computed stay exact, and an edit from that app keeps them.
- `packages/server/tests/response-enums.test.ts` walks every enum that a response of the exported document holds. It fails when one is neither gated nor listed as open, when a gated enum differs from its table, or when a value added after the first release has no version.

## Consequences

- A later server can add error codes, rejection codes, push providers, payment method kinds, image types or roles, and relax a length or a limit, without a new minimum client version.
- A new entity kind or split method needs its version in `VALUE_INTRODUCTIONS`; the type of the table and the test fail without it. A new kind also adds a field to the snapshot, which older clients ignore.
- An app must handle the unknown variant of each response enum: an `Unknown` case in Dart, a default branch in TypeScript, which `switch-exhaustiveness-check` asks for.
- The TypeScript client no longer checks the bounds of amounts and payers of the requests that share their schema with a response; the server still rejects them. The contract test of the server, which parses each response with the generated schemas, checks their shape and formats, no longer their bounds.
- A new hey-api or swagger_parser version is checked against the tests of both clients, which decode a response of a later server and keep the requests strict.

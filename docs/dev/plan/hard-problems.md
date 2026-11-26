# Hard problems and ways to solve them

Relative sizes, without durations: S, M, L, XL. Risk says how likely we are to get it wrong when writing it.

| Problem                                  | Size | Risk   | Approach in brief                                                                                      |
| ---------------------------------------- | ---- | ------ | ------------------------------------------------------------------------------------------------------ |
| Offline synchronization                  | XL   | high   | per-group log, outbox, `rev` per entity, same rules in Dart and TypeScript                             |
| Balances and settlement plan             | L    | medium | integers, deterministic rounding, two implementations, shared fixtures                                 |
| Generated Dart client                    | M    | high   | spike in phase 0 on the real OpenAPI (including the mutation union), fallback to a hand-written client |
| Multi-provider notifications             | L    | medium | the push only carries "group X changed", the text is built on the device                               |
| Participants without account and linking | M    | medium | a participant can only be linked to one account, first come first served                               |
| Offline attachments                      | M    | low    | separate outbox, content addressed by sha256, compression on the device                                |
| Real-time SSE behind a proxy             | S    | medium | one stream per user, heartbeat, proxy guide                                                            |
| Web and mobile authentication            | M    | low    | cookie for the web, bearer for Flutter, listed `Origin` for mobile                                     |
| Deletion and retention                   | S    | medium | deletion markers, purge after a delay, full resync beyond it                                           |
| Amount input                             | S    | low    | exponent per currency, separators according to the language                                            |
| Android publishing                       | M    | medium | `google` and `foss` variants, signing, F-Droid                                                         |

## Offline synchronization

The protocol is in [synchronization.md](synchronization.md).

- **Log numbers without gaps.** A global counter can publish number 12 before 11 (two transactions finishing out of order), and a client that read 12 misses 11 forever. Approach: a `groups.change_seq` counter incremented under a row lock in the same transaction as the write; a group's writes are serialized.
- **Two clients, one protocol.** TypeScript (Dexie) and Dart (Drift) implement the same state machine, aligned by JSON scenarios in `fixtures/` (two devices, disconnection, replay, conflict) and property tests: whatever the delivery order, all devices converge to the same state.

## Balances and settlement plan

- **Rounding.** A total of 10.00 divided by 3 gives 3.34 + 3.33 + 3.33. Largest remainder method; on equal remainders, the cent goes to the smallest identifier (byte order of the UUID), so the result is identical everywhere. Percentages are in basis points (mandatory sum of 10,000) and shares are integer weights.
- **Multiple payers.** A participant's balance is what they paid minus what they owe, across all the group's expenses; the sum of balances is always zero. A reimbursement is an expense with one payer and one share (the payee), so it moves both balances by the same rule. A balance is the sum of up to 10,000 amounts of up to 10^12 minor units, so it can exceed both the amount cap and 2^53: it is a `bigint` in `core` and a decimal string in the API.
- **Settlement plan.** The exact minimum number of transfers is a hard problem. We use the greedy method: the biggest debtor pays the biggest creditor, ties broken by smallest identifier (byte order of the UUID), as for the splits. It gives at most n−1 transfers for the n participants with a non-zero balance, and the same plan in TypeScript and Dart. It is not optimal: for balances −6, −5, +2, +4, +5, the minimum is 3 transfers and the greedy one makes 4. This case is a documentation fixture, not a bug.
- **Integers.** Computing a share does `total × weight` before the division: with TypeScript `number`, the product exceeds 2^53 for large totals and the rounding becomes wrong: the leftover unit can go to the wrong participant while the sum stays right. Within the limits, only the percentages method gets there (10^12 × 10^4 = 10^16; shares stop at 10^12 × 1000 = 10^15). This computation is done in `BigInt`. Dart's 64-bit `int` is enough because the weights are capped (shares from 1 to 1000, percentages from 1 to 10,000 basis points): 10^12 × 10^4 = 10^16, far below 9.2·10^18. These caps live in `shared`.
- **Properties and fixtures.** The properties tested are in [tests.md](tests.md). Fixtures: 20 cases for balances and transfers (empty list, lone creditor, crossed expenses, chain reduced to one transfer, ties, very large amounts, non-optimal case, multiple payers, full and partial reimbursements, ties given in two input orders, ten participants reaching n−1 transfers, and one error case per main rule) and 16 for splitting (10.00 divided by 3, weighted shares, percentages in basis points, exact amounts, a tie broken by identifier given in two input orders, a single participant, the 10^12 cap total, a percentages case whose product exceeds 2^53, fewer units than participants, and errors: zero weight, percentages not summing to 10,000, amounts not summing to the total, duplicate participant, zero total, and a total of 2^53−1 among 3 participants, rejected because it exceeds the 10^12 cap). The reference results come from an independent oracle, a different algorithm (exact rationals, ties on the UUID bytes), never from the code under test; the format is described in `packages/fixtures/README.md`.

## Generated Dart client

hey-api only produces TypeScript. Candidates: openapi-generator (dart-dio) or swagger\_parser. Risks: specification version (3.0 vs 3.1) emitted by zod-openapi, enumerations, null fields, mutation union, SSE outside the specification. Spike: generate on the real OpenAPI as soon as it has five routes. Fallback: a hand-written client (about 25 routes) in `client_dart`, with the same models.

## Multi-provider notifications

The payload sent by a provider only contains the group identifier and the log number. The device synchronizes, then builds the notification itself in the user's language. Consequences: the FCM relay and the UnifiedPush distributors see no content, and the same code serves the three providers. The optional FCM relay only carries this identifier, records nothing and its code is in the repository. On Android, notifications are sorted into type channels (new expense, edit, reimbursement), adjustable in the system settings.

<!-- #region notifications -->

```mermaid
sequenceDiagram
  participant A as Author's device
  participant S as Server
  participant P as Push provider
  participant B as Other device
  A->>S: mutation (new expense)
  S->>S: log, notification job
  S->>P: payload: group and seq only
  P->>B: push (Web Push, UnifiedPush or FCM via relay)
  B->>S: GET /changes?since=lastSeq
  S-->>B: changes
  B->>B: notification built in the user's language
```

<!-- #endregion notifications -->

## Real-time SSE

Bun closes an idle connection after `idleTimeout` (255 s at most): send an SSE comment every 25 s. Browsers do not send a custom header with `EventSource`: the web authenticates by cookie, Flutter by token. A proxy that buffers responses breaks the stream: document `proxy_buffering off` (nginx) and the Caddy and Traefik equivalents. A single stream per user (`GET /v1/events`) multiplexes all their groups: the browser limits HTTP/1.1 connections to 6 per origin, a stream per group would saturate that limit. The stream is only a signal, with no replay: after a disconnection, the client resynchronizes all its groups.

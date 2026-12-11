# Hard problems and ways to solve them

Relative sizes, without durations: S, M, L, XL. Risk says how likely we are to get it wrong when writing it.

| Problem                                  | Size | Risk   | Approach in brief                                                                 |
| ---------------------------------------- | ---- | ------ | --------------------------------------------------------------------------------- |
| Offline synchronization                  | XL   | high   | per-group log, outbox, `rev` per entity, same rules in Dart and TypeScript        |
| Balances and settlement plan             | L    | medium | integers, deterministic rounding, two implementations, shared fixtures            |
| Generated Dart client                    | M    | medium | swagger_parser: sealed union of mutations, presence records for partial updates   |
| Multi-provider notifications             | L    | medium | an encrypted summary for Web Push and UnifiedPush, only "group X changed" for FCM |
| Participants without account and linking | M    | medium | a participant can only be linked to one account, first come first served          |
| Offline attachments                      | M    | low    | separate outbox, content addressed by sha256, compression on the device           |
| Real-time SSE behind a proxy             | S    | medium | one stream per user, heartbeat, proxy guide                                       |
| Web and mobile authentication            | M    | low    | cookie for the web, bearer for Flutter, listed `Origin` for mobile                |
| Deletion and retention                   | S    | medium | deletion markers, purge after a delay, full resync beyond it                      |
| Amount input                             | S    | low    | exponent per currency, separators according to the language                       |
| Android publishing                       | M    | medium | `google` and `foss` variants, signing, F-Droid                                    |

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

hey-api only produces TypeScript. The hard cases are the union of mutations tagged by `type`, untagged unions (an entity or `null`), 64-bit integers, and partial updates where an explicit `null` clears a field while an absent one keeps it. swagger\_parser handles all of them (see [stack](stack.md#common-to-the-monorepo)); openapi-generator's `dart-dio` flattens the union, or wraps it so that a `switch` is not exhaustive, and drops explicit `null` values, which the outbox cannot accept. The SSE stream stays outside the specification.

## Multi-provider notifications

Web Push and UnifiedPush encrypt their payload for the device (RFC 8291): the push service, Google's for Chrome among them, sees only metadata (device, time, size, origin instance). Their payload therefore carries the group, the log number and a summary already written in the language of the account (author, title, amount), so that the notification shows without waiting for a synchronization, which a service worker has little time to run. FCM messages are readable by Google: through the FCM relay, the payload carries only the group identifier and the log number, and the device synchronizes then writes the notification itself. Either way the device synchronizes after a push. The optional FCM relay records nothing and its code is in the repository. On Android, notifications are sorted into type channels (new expense, edit, reimbursement), adjustable in the system settings.

<!-- #region notifications -->

```mermaid
sequenceDiagram
  participant A as Author's device
  participant S as Server
  participant P as Push provider
  participant B as Other device
  A->>S: mutation (new expense)
  S->>S: log, notification job
  S->>P: encrypted payload: group, seq, summary (FCM: group and seq only)
  P->>B: push (Web Push, UnifiedPush or FCM via relay)
  B->>B: notification shown (FCM: after the synchronization)
  B->>S: GET /changes?since=lastSeq
  S-->>B: changes
```

<!-- #endregion notifications -->

## Real-time SSE

Bun closes a connection after `idleTimeout` without a byte (10 s by default, 255 s at most): the server sets it above the heartbeat, a `: heartbeat` comment every 25 s. The stream opens with `Cache-Control: no-cache`, `X-Accel-Buffering: no` (nginx would otherwise hold it even when its configuration forgets `proxy_buffering off`), a `retry: 1000` field and a first event, so that its headers cross a proxy at once. Browsers do not send a custom header with `EventSource`: the web authenticates by cookie, Flutter by token. Behind a proxy, the stream needs buffering and compression off on nginx, a read timeout above the heartbeat and no write timeout; Caddy and Traefik need nothing (see [operations](operations.md#deployment)). A single stream per user (`GET /v1/events`) multiplexes all their groups: the browser limits HTTP/1.1 connections to 6 per origin, a stream per group would saturate that limit. The stream is only a signal, with no replay: after a disconnection, the client resynchronizes all its groups. If a proxy cannot stream at all, the fallback is polling: the client adds a periodic `changes` request once the stream has failed several times in a row.

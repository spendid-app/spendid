# 0002. Server as source of truth and journal-based synchronization

- Status: accepted
- Date: 2026-11-23
- Issue: #12

## Context

Users must be able to enter expenses offline, on the web as well as on mobile. The rejected alternatives are local-first with CRDTs (complex, out of scope) and clients that compute balances on their own (two implementations that drift apart). The plan (`synchronisation.md`, `donnees-api.md`) details the protocol.

## Decision

The server is the source of truth: it validates, computes shares (largest remainder), assigns `rev` and `seq` and is authoritative for balances. Clients send intents (mutations) and only compute locally to display offline; on synchronization, the server values replace their estimates.

Every write in a group leaves a row in a per-group numbered journal (`change_log`, `seq` counter). A client synchronizes through three routes: `POST /groups/{id}/mutations` (a batch from its outbox, replayable thanks to UUIDv7 identifiers created on the client), `GET /groups/{id}/changes?since=N` and `GET /groups/{id}/snapshot`.

## Consequences

- Replayed mutations, or mutations interrupted by the network, are harmless; conflicts are detected through `rev` and handed back to the user.
- The activity feed is derived from the journal, with no table of its own.
- Deletions leave tombstones, purged after a delay; a cursor that is too old requires a snapshot.
- Destructive or security actions require the network.
- Balances are computed on the server (SQL) and on the clients (`core`, `core_dart`); only the server is authoritative.

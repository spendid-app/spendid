# 0005. One SSE stream per user

- Status: accepted
- Date: 2026-11-23
- Issue: #12

## Context

Clients need to know that a group has changed so they can synchronize without waiting for a user action. WebSocket or Hocuspocus bring a bidirectional protocol the project does not need: writes already go through `POST /mutations`. One stream per group would multiply the connections of a user who belongs to many groups.

## Decision

The server exposes a single SSE stream per user (`GET /v1/events`, Hono `streamSSE`) that multiplexes all of the user's groups. The stream is a signal, not a data channel: it announces "group X changed" and the client triggers a synchronization through the usual routes (`changes`). Synchronization stays correct without it.

## Consequences

- One connection per device, automatic reconnection, no sensitive data in the stream.
- Reverse proxies must disable buffering: a setting to document, and a phase 0 spike validates SSE behind a proxy.
- No bidirectional real time and no collaborative editing; a future change goes through a new ADR.
- A single server instance per deployment in v1: the signal is broadcast in memory.

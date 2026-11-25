# 0019. SSE behind a reverse proxy

- Status: accepted
- Date: 2026-11-25
- Issue: #26

## Context

[ADR 0005](0005-one-sse-stream-per-user.md) gives each user a single SSE stream, and leaves open whether it survives the reverse proxies that self-hosters put in front of the server. The plan names Caddy, nginx and Traefik, a 25 s heartbeat, and asks for configuration examples for the documentation ([roadmap](../plan/roadmap.md), [stack](../plan/stack.md)).

The spike serves a Hono `streamSSE` stream from Bun (`packages/server/spikes/sse-proxy/`), one per user, and runs it behind Caddy 2.11.9, nginx 1.30.8 and Traefik 3.8.0 in Docker, each reading the documentation example unchanged. Observed results:

- With the examples, a signal crosses each proxy in under 15 ms, a stream silent for 70 s apart from its heartbeats stays open, and the client resumes after a restart of each proxy and after a restart of the server.
- Bun closes a connection after 10 s without a byte (`idleTimeout`): without a higher value the stream is cut every 10 s, before the first heartbeat.
- nginx with buffering and gzip both on holds the events and even the headers: nothing reaches the client. The `X-Accel-Buffering: no` response header avoids it even when the configuration forgets `proxy_buffering off`. Buffering alone, or gzip alone, does not delay the events.
- nginx with a `proxy_read_timeout` below the heartbeat (20 s) cuts the stream every 20 s. nginx's default HTTP/1.0 to the upstream still streams.
- Traefik with an entry point `writeTimeout` (20 s) cuts the stream at its first write after the timeout. Its default `readTimeout` of 60 s covers the request only. Its `compress` middleware and Caddy's `encode` do not hold the events.
- Caddy and Traefik need no setting for SSE.

## Decision

- The stream is written as the spike writes it: `Cache-Control: no-cache` and `X-Accel-Buffering: no` headers, a `retry: 1000` field and a first event as soon as it opens so that the headers cross the proxy at once, then a `: heartbeat` comment every 25 s. The stream carries no replay: after a reconnection the client resynchronizes.
- The server passes an `idleTimeout` above the heartbeat to `Bun.serve` (60 s in the spike).
- The proxy examples of the self-hosting guide (`packages/site/docs/en/self-hosting/reverse-proxy.md` and its folder) are the supported configurations, with the settings that matter and what breaks without them: buffering and compression off for `/v1/events` on nginx, a read timeout above the heartbeat, no write timeout, HTTP/1.1 to the server and HTTP/2 to the browsers.
- `bun run smoke:sse-proxy` runs the smoke test locally, and the `SSE proxy` workflow runs it when the spike, the examples or the Compose file change. The proxy images in `docker/compose.sse-proxy.yaml` are pinned by tag and digest and used only by the test. License check: Caddy is Apache-2.0, nginx BSD-2-Clause, Traefik MIT; they run as separate processes, are not distributed with spendid and are compatible with AGPL-3.0.
- The spike code stays out of `src/`: the `GET /v1/events` route reuses its stream format with the real user and groups.

If a proxy cannot stream even with these settings, the fallback is polling: the client already resynchronizes on opening, on network return and after each local action, and would add a periodic `changes` request (every 30 s for example) when the stream fails several times in a row. The stream is a signal and synchronization stays correct without it.

## Consequences

- Self-hosters with Caddy or Traefik have nothing SSE-specific to configure; nginx needs a dedicated `location`, and the server header covers the most common omission.
- The HTTP/1.1 limit of 6 connections per domain in browsers is not covered by the smoke test, whose client speaks HTTP/1.1; the guide recommends HTTP/2 to the browsers.
- The smoke test takes about two minutes, because of the 70 s silent hold; it runs on paths that touch the stream or the examples, not on every push.
- A new proxy setting that matters goes into the guide and its example file, and the smoke test checks it.

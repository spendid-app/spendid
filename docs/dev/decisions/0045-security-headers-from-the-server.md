# 0045. The server sends the security headers, the reverse proxy only HSTS

- Status: accepted
- Date: 2026-12-08
- Issue: #206

## Context

The [security plan](../plan/security.md#web-application) asks for the security headers both through Hono and through the reverse proxy examples. Writing each value in two places, then in three proxy syntaxes, lets them drift; nginx's `add_header` also repeats a header that the server already sends, and a browser then enforces both content security policies. An instance reached without an example proxy must still send them.

The session cookie is `SameSite=Lax`, so a browser sends it only from a web client on the same site as the instance.

Rejected options:

- Setting the headers in the proxies as well: the copies bring nothing over the headers of the server.
- `Strict-Transport-Security` from the server: it listens on plain HTTP and does not know whether its domain, and the sibling names that `includeSubDomains` covers, are served over TLS only.
- Hono's default `Cross-Origin-Resource-Policy: same-origin`: a web client on a sibling domain listed in `WEB_URLS` could not show a photo in an `<img>`.

## Decision

- The server sends on every response, errors, preflights and event streams included (`src/middlewares/security-headers.ts`):
  - `Content-Security-Policy: default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'`;
  - `Referrer-Policy: no-referrer`;
  - `Permissions-Policy: camera=(), geolocation=(), microphone=(), payment=(), usb=()`;
  - `Cross-Origin-Resource-Policy: same-site`, `X-Frame-Options: DENY`, and the other defaults of Hono's `secureHeaders`.
- The reverse proxy examples forward them unchanged and add only `Strict-Transport-Security: max-age=31536000`, without `includeSubDomains`. `bun run smoke:sse-proxy` checks both.
- CORS, with credentials, is answered by the server alone, to the origins of `BASE_URL` and `WEB_URLS` (`src/middlewares/cors.ts`). Any other origin gets no `Access-Control-*` header.

## Consequences

- A proxy other than the examples needs no header setting beyond HSTS, and must not add a second content security policy.
- A web client on another site than the instance can call the API, but not with the session cookie: it needs the bearer token.
- A feature that needs the camera, the location or a resource from elsewhere changes the policy first.
- The web client does not yet fit this policy: Nuxt UI writes its theme colors in an inline `<style>` element at run time (`nuxt-ui-colors`), which the policy blocks. The server does not serve the client yet; [#230](https://github.com/spendid-app/spendid/issues/230) either makes the client do without it or records the exception it adds.
- The unstyled error page of better-auth under `/auth/error` only shows on a development server: in production it redirects.

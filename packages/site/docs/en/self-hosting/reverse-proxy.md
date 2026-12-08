# Reverse proxy

spendid listens on plain HTTP, port 3000. In production, put a reverse proxy in front of it to terminate TLS and serve your domain. Any proxy works for the API; the real-time stream needs a few settings, described below with a working example for Caddy, nginx and Traefik.

The examples call the server container `spendid` and the domain `spendid.example.com`: replace both with yours. Each file is used unchanged by the project's smoke test (`bun run smoke:sse-proxy`), which checks that a signal crosses the proxy, that a stream silent for 70 s stays open, and that clients resume after a restart of the proxy or of the server.

## What the real-time stream needs

`GET /v1/events` is a [server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html) stream: one long HTTP response per device that tells it when one of its groups changed. The server writes a heartbeat comment every 25 seconds and sends `retry: 1000`, so a cut stream comes back one second later; after a reconnection the app resynchronizes, nothing is lost.

| Setting                        | Value                                                   | Without it                                                                                                            |
| ------------------------------ | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Buffering and compression      | both off for `/v1/events`                               | nginx with both on holds the events, and even the headers, in its compression buffer: the app never receives a signal |
| Read timeout (from the server) | longer than the 25 s heartbeat; 60 s is the usual value | a shorter one closes every stream between two heartbeats, and clients reconnect in a loop                             |
| Write timeout (to the client)  | none, the default of the three proxies                  | the stream is closed at its first write after the timeout                                                             |
| HTTP version to browsers       | HTTP/2, which comes with TLS                            | browsers open at most 6 HTTP/1.1 connections per domain, and each tab holds one stream: the seventh tab stops loading |
| HTTP version to the server     | HTTP/1.1 with keep-alive                                | nginx's default, HTTP/1.0, still streams but opens a new connection to the server for each request                    |

The server already sends `Cache-Control: no-cache` and `X-Accel-Buffering: no` on the stream. The second header turns nginx buffering off for that response even if your configuration forgets it, which is why nginx streams even with buffering and compression on, unless `proxy_ignore_headers` drops that header. The browser limit of HTTP/1.1 is not covered by the smoke test, which speaks HTTP/1.1 to the proxies.

## Request bodies

The server limits the body of every request, and answers 413 to a larger one without reading more of it than the limit: 1 MiB by default, 64 KiB under `/auth`, the size of the photo for an upload (`LIMIT_PHOTO_MB`, 5 MiB for a profile photo), and for the import of a group, the largest, the largest export of a group within the limits of the instance: about 262 MiB with the default limits, more if you raise `LIMIT_PARTICIPANTS` or `LIMIT_EXPENSES` (see [configuration](./configuration.md#storage-and-limits)). nginx refuses any body over 1 MiB by default, which would stop photo uploads and imports with its own 413 answer, so the example sets `client_max_body_size 262m`, the largest body of the server with the default limits: raise it if you raise them. Caddy and Traefik set no limit on bodies by default and leave it to the server.

## Private routes

Two routes outside the API are meant for monitoring, not for browsers or the app:

| Route     | Through the proxy | Why                                                                                   |
| --------- | ----------------- | ------------------------------------------------------------------------------------- |
| `/health` | forwarded         | it tells only that the process is alive, and an uptime check from outside may call it |
| `/ready`  | answered 404      | it queries the database at each call, and tells whether the instance is in trouble    |

Each example below answers `/ready` itself, with 404, before forwarding anything. A load balancer or an orchestrator calls it on `spendid:3000`, from the internal network that the proxy shares with the server (see [monitoring](./operations#health-logs-and-stop)). The smoke test checks that each proxy keeps it private.

## Security headers

The server sends these on every response, so the proxy only has to forward them:

| Header                         | Value                                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `Content-Security-Policy`      | `default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'` |
| `Referrer-Policy`              | `no-referrer`                                                                                        |
| `Permissions-Policy`           | `camera=(), geolocation=(), microphone=(), payment=(), usb=()`                                       |
| `Cross-Origin-Resource-Policy` | `same-site`                                                                                          |
| `X-Frame-Options`              | `DENY`                                                                                               |
| `X-Content-Type-Options`       | `nosniff`                                                                                            |

Do not set them again in the proxy: a second `Content-Security-Policy` applies on top of the first. [CORS](./configuration#server) is also answered by the server alone, so the proxy needs no setting for it.

The one header left to the proxy is `Strict-Transport-Security`, since TLS ends there. Each example sets it for a year, without `includeSubDomains`; browsers then refuse plain HTTP for your domain during that time, so remove the line if you may serve it without TLS again. The smoke test checks that each proxy forwards the headers of the server unchanged.

## Caddy

`Caddyfile`:

<<< ./reverse-proxy/Caddyfile{txt}

Nothing else is needed: Caddy obtains the certificate, serves HTTP/2, flushes `text/event-stream` responses at once and sets no timeout on them. Its `encode` directive can stay on: it does not hold the events.

## nginx

`nginx.conf`, to put in `/etc/nginx/conf.d/`:

<<< ./reverse-proxy/nginx.conf{nginx}

For HTTPS, change `listen 80;` to `listen 443 ssl;`, add `http2 on;` and your `ssl_certificate` and `ssl_certificate_key` lines (for example from Certbot), and redirect port 80 to HTTPS in a second `server` block. Keep `proxy_read_timeout` above 25 s.

## Traefik

Static configuration, `traefik.yaml`:

<<< ./reverse-proxy/traefik.yaml{yaml}

Dynamic configuration, `spendid.yaml`:

<<< ./reverse-proxy/spendid.yaml{yaml}

Traefik flushes `text/event-stream` responses at once, and its `compress` middleware skips them. Its entry point `readTimeout` (60 s by default) only covers reading the request, so it does not cut the stream; never set `respondingTimeouts.writeTimeout` on the entry point that serves spendid. For HTTPS, add a `websecure` entry point on `:443` with a certificate resolver and point the router to it: Traefik then serves HTTP/2. With the Docker provider, the same router, middleware and service are declared as labels on the `spendid` container.

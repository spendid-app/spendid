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

## Caddy

[Caddyfile](./reverse-proxy/Caddyfile):

```caddy
{$SPENDID_ADDRESS:spendid.example.com} {
	reverse_proxy spendid:3000
}
```

Nothing else is needed: Caddy obtains the certificate, serves HTTP/2, flushes `text/event-stream` responses at once and sets no timeout on them. Its `encode` directive can stay on: it does not hold the events.

## nginx

[nginx.conf](./reverse-proxy/nginx.conf), to put in `/etc/nginx/conf.d/`:

```nginx
server {
    listen 80;
    server_name spendid.example.com;

    location / {
        proxy_pass http://spendid:3000;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /v1/events {
        proxy_pass http://spendid:3000;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_cache off;
        gzip off;
        proxy_read_timeout 60s;
    }
}
```

For HTTPS, change `listen 80;` to `listen 443 ssl;`, add `http2 on;` and your `ssl_certificate` and `ssl_certificate_key` lines (for example from Certbot), and redirect port 80 to HTTPS in a second `server` block. Keep `proxy_read_timeout` above 25 s.

## Traefik

Static configuration, [traefik.yaml](./reverse-proxy/traefik.yaml):

```yaml
entryPoints:
  web:
    address: ":80"

providers:
  file:
    filename: /etc/traefik/spendid.yaml
```

Dynamic configuration, [spendid.yaml](./reverse-proxy/spendid.yaml):

```yaml
http:
  routers:
    spendid:
      rule: Host(`spendid.example.com`)
      entryPoints:
        - web
      service: spendid
  services:
    spendid:
      loadBalancer:
        servers:
          - url: http://spendid:3000
```

Traefik flushes `text/event-stream` responses at once, and its `compress` middleware skips them. Its entry point `readTimeout` (60 s by default) only covers reading the request, so it does not cut the stream; never set `respondingTimeouts.writeTimeout` on the entry point that serves spendid. For HTTPS, add a `websecure` entry point on `:443` with a certificate resolver and point the router to it: Traefik then serves HTTP/2. With the Docker provider, the same router and service are declared as labels on the `spendid` container.

# Self-hosting

Run your own spendid server. It is in development and not released yet: you build the image from the sources, and what you get is the server and its API, without a web or mobile app so far.

- [Installation](./installation): build the image and start it with SQLite or PostgreSQL.
- [Network access](./network-access): reach the instance from other devices, over plain HTTP on a private network or over HTTPS with Tailscale or a Cloudflare tunnel.
- [Operations](./operations): choosing the database, the Compose files, the environment variables, the reverse proxy, logs, password resets and updates.
- [Configuration](./configuration): every environment variable, with its default, its limits and the secrets given as files.
- [Reverse proxy](./reverse-proxy): put Caddy, nginx or Traefik in front of the server, with the settings the real-time stream needs.
- [Backup and restore](./backup): what to back up, how to restore it and how to test it.
- [API reference](../api/reference): how to call the server.

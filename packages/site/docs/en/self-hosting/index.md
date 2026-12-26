# Self-hosting

Run your own spendid server: one container that serves the web app and its API, from a published image.

- [Installation](./installation): start the server with SQLite or PostgreSQL.
- [Network access](./network-access): reach the instance from other devices, over plain HTTP on a private network or over HTTPS with Tailscale or a Cloudflare tunnel.
- [Compose files](./compose-files): what each one starts, with its env file.
- [Operations](./operations): choosing the database, the environment variables, the reverse proxy, logs, password resets and updates.
- [Configuration](./configuration): every environment variable, with its default, its limits and the secrets given as files.
- [Reverse proxy](./reverse-proxy): put Caddy, nginx or Traefik in front of the server, with the settings the real-time stream needs.
- [Backup and restore](./backup): what to back up, how to restore it and how to test it.
- [API reference](../api/reference): how to call the server.

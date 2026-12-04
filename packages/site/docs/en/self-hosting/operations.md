# Operations

What an instance is made of and how to run it day to day. To set one up, follow the [installation](./installation).

An instance is one server container, `spendid`, that listens on plain HTTP on port 3000, keeps its media on a volume and its data in SQLite or PostgreSQL. **Run exactly one server per instance**: the real-time streams, the rate limits and the change signals live in its memory.

## SQLite or PostgreSQL

|              | SQLite                                | PostgreSQL                  |
| ------------ | ------------------------------------- | --------------------------- |
| Meant for    | a family or a small team              | an instance with many users |
| Containers   | one                                   | two                         |
| Writes       | one at a time                         | concurrent                  |
| Compose file | `compose.minimal.yaml`                | `compose.yaml`              |
| Backup       | one database file, with `VACUUM INTO` | `pg_dump`                   |

Both are fully supported and the server behaves the same on either. **There is no automatic migration from one to the other.** The <a target="_blank" href="../api/explorer#tag/import-and-export/GET/groups/{groupId}/export.json" v-pre>JSON export</a> of a group can be imported into another instance, group by group, but it carries no account, membership, payment method or photo.

Keep a SQLite database on a local disk, since its write-ahead log does not work over a network filesystem, and do not share its file between servers.

## Compose files

Both files are in `docker/`. They run the image `ghcr.io/spendid-app/spendid:0.1.0`, which you [build yourself](./installation#build-the-image) until releases are published. `SPENDID_TAG` selects another tag of that image.

### Minimal: SQLite

`compose.minimal.yaml`, with its `minimal.env`:

<<< ../../../../../docker/compose.minimal.yaml{yaml}

<<< ../../../../../docker/minimal.env{ini}

### Complete: PostgreSQL

`compose.yaml`, with its `complete.env` and the three files of `docker/secrets/`:

<<< ../../../../../docker/compose.yaml{yaml}

### The distroless variant

The default image has a shell. A smaller one without shell or package manager is built with the other target:

```txt
docker build --file docker/Dockerfile --target runtime-distroless --tag ghcr.io/spendid-app/spendid:0.1.0-distroless .
```

Start it with `SPENDID_TAG=0.1.0-distroless`. The [backup and restore](./backup) commands that run `sh`, and the [backup service](./backup#schedule-it), need the default image: build it too and give its tag in `SPENDID_BACKUP_TAG`.

## Environment variables

The server is configured only through environment variables. [Configuration](./configuration) describes each one, with its default and its limits. `complete.env` lists them all by name; an empty one counts as unset:

<<< ../../../../../docker/complete.env{ini}

With `compose.yaml`, `DATABASE_URL` and `SECRET_KEY` come from the files of `docker/secrets/`: leave them empty in `complete.env`, since giving both is refused.

After a change to an env file, recreate the container: `docker compose --file <file> up --detach --wait`. After a change to the content of a secret file only, add `--force-recreate`.

## Behind a reverse proxy

Terminate HTTPS in a reverse proxy: browsers only keep the session cookie over HTTPS. The [reverse proxy guide](./reverse-proxy) has a tested configuration for each of the three:

| Proxy               | What it needs for spendid                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------- |
| Caddy (recommended) | nothing beyond the route: HTTPS is automatic and the real-time stream goes through                 |
| Traefik             | nothing for the stream either; never set a write timeout on its entry point                        |
| nginx               | buffering and compression off and a read timeout above 25 s on `/v1/events`, a larger request body |

Then:

- Set `BASE_URL` to the public `https://` URL.
- Make the proxy send `X-Forwarded-For` and `X-Forwarded-Proto`, as the examples do, and set `TRUST_PROXY=true`, so that rate limits count each client rather than the proxy.
- Keep `/ready` and `/metrics` off the public domain, as the [examples](./reverse-proxy#private-routes) do.
- **Let only the proxy reach port 3000.** With `TRUST_PROXY`, a client that reaches the server directly can choose the address it is counted as. For a proxy on the host, publish `"127.0.0.1:3000:3000"`; for a proxy in a container, attach it to the network of the project (`spendid_default`) and remove `ports`. Docker publishes ports past the rules of firewalls such as `ufw`.

## Health, logs and stop

- `GET /health` answers `{"status":"ok"}` while the process is alive. It does not check the database. The image has a health check that calls it.
- `GET /ready` answers 200 `{"status":"ready"}` when the database answers within 5 seconds and has every migration of the server applied, and 503 `{"status":"unavailable"}` otherwise. The cause is written in the logs only. Point a load balancer or an orchestrator at it, every few seconds at most, since each call queries the database.
- `GET /metrics` serves [Prometheus](https://prometheus.io/) metrics once [`METRICS_TOKEN`](./configuration#monitoring) is set, and answers like an unknown route otherwise. See [metrics](#metrics).
- Logs go to the standard output (`docker compose --file <file> logs spendid`), as JSON lines without personal data or amounts. [`LOG_LEVEL`](./configuration#logs) sets how much is written. Docker keeps them without limit unless its logging driver is configured to rotate them.
- `docker compose stop` sends `SIGTERM`: the server [stops cleanly](./configuration#stopping-the-server).
- The server runs its own daily tasks: it purges data past its retention, removes media files that nothing references, and deletes the accounts and empty groups that are due. Nothing needs to be scheduled for it; backups have an [optional service](./backup#schedule-it).

Importing a very large group takes a lot of memory: see [storage and limits](./configuration#storage-and-limits).

### Metrics

With `METRICS_TOKEN` set, `GET /metrics` answers a scraper that sends the token as a bearer token, and 401 to any other request. It holds counts and durations only, never a path, an identifier or a text that a user sent:

| Metric                                  | Type      | Labels                      | Meaning                                                              |
| --------------------------------------- | --------- | --------------------------- | -------------------------------------------------------------------- |
| `spendid_http_requests_total`           | counter   | `method`, `route`, `status` | requests answered since the server started                           |
| `spendid_http_request_duration_seconds` | histogram | `method`, `route`           | time to answer a request, until its headers are ready                |
| `spendid_sse_connections`               | gauge     |                             | real-time streams open                                               |
| `spendid_jobs_due`                      | gauge     |                             | background jobs whose time has come, waiting to run; it stays near 0 |

`route` is the pattern of the route, such as `/v1/groups/:groupId`, and `method` is `OTHER` for an unusual method. The counters start again from zero when the server restarts.

Prometheus scrapes the server on the internal network, never through the public domain. With Prometheus attached to the network of the project, and the token in a file next to its configuration:

```yaml
scrape_configs:
  - job_name: spendid
    authorization:
      credentials_file: /etc/prometheus/spendid_metrics_token
    static_configs:
      - targets: ["spendid:3000"]
```

## Reset a forgotten password

Without [e-mail](./configuration#e-mail), a user who forgot their password cannot reset it alone: the administrator gives the account a new one with the reset command, from the folder of the Compose file, while the server runs:

```txt
docker compose --file compose.minimal.yaml exec spendid bun src/reset-password.ts alice@example.org
```

It works the same with `compose.yaml` and with the distroless variant. The command asks for the new password twice without showing it. The password is never given on the command line, where it would stay in the shell history. A script writes it on the standard input instead, with `exec --no-TTY` (`-T`), as the first line:

```txt
docker compose --file compose.minimal.yaml exec --no-TTY spendid bun src/reset-password.ts alice@example.org < new-password.txt
```

The password follows the rules of a sign-up (10 to 128 characters). The command signs the account out of every device, logs the identifier of the account and the number of sessions revoked, never the password or the address, and exits with code 0. An unknown address, a refused password or a database that the server has not migrated yet ends with a message and code 1. Then hand the new password to its owner through a channel you trust.

## Update

1. [Back up](./backup).
2. Get the new sources and [build the image](./installation#build-the-image) again. `git` refuses to overwrite an env file you edited when a new version changes it: keep your values aside, take the new file and set them again.
3. `docker compose --file <file> up --detach --wait`, which recreates the server with the new image. `GET /v1/server` then answers the new `version`.

The server applies the missing database migrations when it starts, in one transaction: if one fails, the database is left as it was and the server stops with an error. **There is no downgrade**: to go back, [restore the backup](./backup#restore) taken before the update, with the former image.

Until the first release, a new version may not read your database at all; the server then refuses to start and says that a migration was modified.

To rotate `SECRET_KEY`, follow [rotating the secret key](./configuration#rotating-the-secret-key).

# Operations

### Environment variables

A variable is read in a single module (`utils/vars.ts`), validated by zod at startup (the server refuses to start with a clear message, for example for a limit above its maximum) and listed in `docker/complete.env`; the mandatory ones also in `docker/minimal.env`. An empty value counts as unset. `SECRET_KEY`, `SECRET_KEY_PREVIOUS`, `DATABASE_URL` (which carries the database password) and `SMTP_URL` can instead be given as `<name>_FILE`, the path of a file whose content is the value (Docker secrets); setting both a variable and its `_FILE` is refused.

| Variable                                     | Required    | Role                                                                                                                             |
| -------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                               | yes         | postgres://… or sqlite:///data/spendid.db                                                                                        |
| `BASE_URL`                                   | yes         | Public URL of the instance (links, cookies, CORS)                                                                                |
| `SECRET_KEY`                                 | yes         | Secret of at least 32 bytes: signatures, payment-method encryption                                                               |
| `SECRET_KEY_VERSION`                         | no          | Key version of the payment methods that `SECRET_KEY` encrypts (default 1, maximum 32,767), raised by one at each rotation        |
| `SECRET_KEY_PREVIOUS`                        | no          | During a rotation, the secret of the version before, read only to decrypt (see [Rotating `SECRET_KEY`](#rotating-secret_key))    |
| `WEB_URLS`                                   | no          | Additional allowed origins (default: `BASE_URL`)                                                                                 |
| `REGISTRATION`                               | no          | `open` (default), `invite` (`INVITE_CODE` or a valid group invitation link), `closed` (no sign-up, even with a link)             |
| `INVITE_CODE`                                | if `invite` | Registration code                                                                                                                |
| `SMTP_URL`, `SMTP_FROM`                      | no          | E-mails (verification, reset); without them, no e-mail verification and forgotten passwords go through an administration command |
| `STORAGE_DIR`                                | no          | Media folder (default `/data/media`)                                                                                             |
| `LIMIT_PARTICIPANTS`, `LIMIT_EXPENSES`       | no          | Per-group limits (defaults: 100 and 10,000; maximums: 1,000 and 1,000,000, so that a balance stays below 2^63)                   |
| `LIMIT_PHOTOS_PER_EXPENSE`, `LIMIT_PHOTO_MB` | no          | Attachment limits (defaults: 5 and 5; maximums: 20 and 20)                                                                       |
| `EVENT_STREAMS_PER_ACCOUNT`                  | no          | Event streams an account holds open at once (default 10, maximum 100); one more ends the oldest                                  |
| `IMAGE_ENCODES`                              | no          | Images (photos, profile photos) re-encoded at once (default 2, maximum 16); the other uploads wait their turn                    |
| `PUSH_WEBPUSH`                               | no          | `true` enables Web Push (VAPID keys generated on first start and stored in the database)                                         |
| `PUSH_UNIFIEDPUSH`                           | no          | `true` enables UnifiedPush                                                                                                       |
| `PUSH_FCM_RELAY_URL`, `PUSH_FCM_RELAY_TOKEN` | no          | Enables FCM through a relay (the project's or another)                                                                           |
| `MIN_CLIENT_VERSION`                         | no          | Minimum version of accepted mobile clients (`major.minor.patch`)                                                                 |
| `LOG_LEVEL`                                  | no          | `trace`, `debug`, `info` (default), `warning`, `error` or `fatal`                                                                |
| `TRUST_PROXY`                                | no          | Reads the real IP from `X-Forwarded-For`                                                                                         |
| `PORT`                                       | no          | 3000 by default                                                                                                                  |
| `POSTGRES_POOL_SIZE`                         | no          | Connections of the PostgreSQL pool (default 10)                                                                                  |
| `BETTER_AUTH_TELEMETRY`                      | no          | Read by better-auth; must stay unset or `false`, the server refuses to start when it enables telemetry                           |

### Rotating `SECRET_KEY`

Payment methods are encrypted with a key derived from `SECRET_KEY`, and each value keeps the version of its key. The server reads the current version and the one before, so one rotation runs at a time: the re-encryption finishes before the next one starts. To rotate it:

1. Set `SECRET_KEY_PREVIOUS` to the current secret, `SECRET_KEY` to a new one, raise `SECRET_KEY_VERSION` by one, and restart. The server writes with the new key and still reads the values of the old one. Every session is signed out, since `SECRET_KEY` also signs them.
2. Run the re-encryption command, `bun src/reencrypt-payment-methods.ts` in `packages/server` (in the image, from the folder of the Compose file: `docker compose --file compose.minimal.yaml exec spendid bun src/reencrypt-payment-methods.ts`). It moves every value to the new key, checks that those already on it decrypt, and logs how many it moved. A value it cannot read is left as it is and named by the identifier of its payment method, with its cause; the command then exits with code 1.
3. Remove `SECRET_KEY_PREVIOUS` and restart. Removed before the command ran, it leaves the values of the old version unreadable until the secret is given back; a backup made before the rotation needs the old secret too.

### Deployment

- Single image `ghcr.io/<org>/spendid` (server + static web served by Hono), multi-architecture amd64 and arm64 built by buildx in CI (Raspberry Pi and ARM servers included), non-root user, `HEALTHCHECK` on `/health`, read-only filesystem except `/data`. The image runs the sources on Bun with their production dependencies, without a build step, so it runs exactly what the tests run and native modules such as sharp keep their platform binary. The default image is based on Bun's Debian slim image, which keeps a shell and a package manager for self-hosters who debug; a distroless variant, smaller and without either, is published under the `-distroless` tag suffix. CI re-encodes an image in each built image, so that a missing native library fails CI rather than a server.
- `docker/compose.yaml` (complete): `spendid` and `postgres:19` services, `pgdata` and `media` volumes, `restart: unless-stopped`, secrets through files, every variable in `complete.env`.
- `docker/compose.minimal.yaml`: `spendid` alone on SQLite (a single container, a single `/data` volume), with the 3 required variables (`DATABASE_URL`, `BASE_URL`, `SECRET_KEY`) in `minimal.env`.
- Reverse proxy examples in the docs: Caddy (recommended: automatic HTTPS), Traefik (Docker labels) and nginx. They are the supported configurations, and `bun run smoke:sse-proxy` checks them: a signal crosses each proxy, a silent stream stays open, and the client resumes after a restart. nginx needs a dedicated `location` for `/v1/events` with buffering and compression off; every proxy needs a read timeout above the 25 s heartbeat, no write timeout, HTTP/1.1 to the server and HTTP/2 to the browsers (a browser opens at most 6 HTTP/1.1 connections per domain). They forward `X-Forwarded-*`, keep the headers of the server and add only `Strict-Transport-Security`.

### Backup and restore

- What to back up: the database (PostgreSQL, or SQLite through VACUUM INTO triggered by a server command, `bun src/backup-sqlite.ts <file>`, never by copying the file while it is being written), the media folder, and the value of `SECRET_KEY` (separately).
- Optional `backup` service in both Compose files, off by default (profile `backup`): every day at `BACKUP_TIME` it backs up the database (the SQLite command in the default spendid image, or `pg_dump -Fc` in the `postgres` image pinned by digest) then the media folder into a dated folder of the `backups` volume, readable by its owner only, and removes the backups older than `BACKUP_RETENTION_DAYS` only after a successful one. A failure is logged and turns the service unhealthy. It never holds `SECRET_KEY`.
- Documentation: manual backup commands, the backup service, step-by-step restore procedure, and a restore test recommended.
- After a restore, the log of a group may end before the `lastSeq` of its clients, and new writes then reuse numbers that clients already saw. Each log entry carries a random `entry_id` and a client sends the one it holds with its `since`: when the entry at that number is missing or has another `entry_id`, the server answers `resetRequired`, the client resynchronizes from the snapshot and its pending mutations are replayed. No step of the restore procedure is needed for this.
- JSON group export: a user feature, not an instance backup (no payment methods, no accounts).

### Updates and compatibility

- Semantic versioning, a changelog per version, image tags `x.y.z` and `x.y`. No `latest` tag: the docs and compose examples always pin a version.
- The server must always accept mobile clients of the previous minor version. Otherwise `MIN_CLIENT_VERSION` makes it answer 426 and the app shows "update required" without losing the outbox; the public `GET /v1/server` serves that minimum with the version of the server, even to a client too old for the other routes. The client sends `x-spendid-client: <platform>/<major>.<minor>.<patch>` (for example `android/1.4.0`); the snapshot, changes, mutations, activity and group list routes (`/v1/groups`) compare its version, accept a request without the header and answer 400 `invalid_request` to a malformed one.
- Responses evolve without breaking older clients, or an older app would stop synchronizing, or fail to read `GET /v1/server`, the one route that tells it to update: requests stay strict, but a later server may add a field or a value to a response enum, or relax a length or a range, and both generated clients still read it, an unknown enum value kept as such. A new entity kind of the log or split method carries the version of the apps that first knows it: an older app gets no entry of that kind in the changes, and every expense split by that method reads to it as split by `amounts`.
- Database migrations forward only, in two steps for destructive changes (add, migrate, remove one version later). No version rollback without restoring the backup. The server applies the pending migrations at startup, before it listens, in one transaction (under an advisory lock on PostgreSQL, so that two instances started at once apply each migration once), and exits when one fails or an applied migration was modified. A command that opens the database without the server never migrates and refuses a database that is behind.
- Every `postgres` image (complete compose, its backup service, test compose, CI) is pinned to the same major version by digest, and the backup runs `pg_dump` from that image, so its client is never older than the server. Dependabot proposes new majors too; moving to one is a deviation from the plan, which updates [stack](stack.md), the tests and the documentation together, and from the first release on also documents an upgrade path for instances (`pg_upgrade`, or a dump and restore).
- Android app update: publication on GitHub Releases (signed APK, published key fingerprint), F-Droid or IzzyOnDroid for the foss flavor, Play Store for the google flavor later.

### Observability

- JSON logs on stdout (LogLayer over LogTape, one JSON object per line), without personal data or amounts. The fields of one list (payment methods, passwords, tokens, cookies, secrets, e-mails, phone numbers, URLs carrying a password) are masked at any depth of a logged object or error. So are the `detail`, `where`, `internalQuery` and `hint` of an error, which quote row values. Routes `/health` (alive) and `/ready` (database reachable, migrations up to date). No metrics route: the server is observed through its logs, `/health` and `/ready`, which spares the host a secret and a route to keep private.
- `SIGTERM` (`docker stop`) stops the server cleanly: it refuses new requests, closes the open SSE streams, waits for the requests in progress, closes the database, then exits with code 0.
- Indicative sizing: a small instance (1 vCPU, 512 MiB) is enough for a few hundred users; each SSE connection costs a few tens of KiB.

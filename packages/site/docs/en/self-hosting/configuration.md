# Environment variables

The server is configured only through environment variables, in the `.env` file beside your `compose.yaml`. Write one variable per line, then [apply the change](./maintenance#change-a-setting):

```ini
REGISTRATION=invite
INVITE_CODE=a-code-of-your-choice
```

Only the three [required variables](#required-variables) must be set. An empty value, such as `LIMIT_EXPENSES=`, counts as unset: the default applies. Booleans accept `true`, `false`, `1`, `0`, `yes`, `no`, `on` and `off`.

The values are read and checked once, at startup. When one is missing or invalid, the server refuses to start, logs which variables are wrong (never their values) and exits with code 1.

## Required variables

| Variable       | Format                                                                                | Role                                                                 |
| -------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `DATABASE_URL` | `postgres://user:password@host:5432/name`, `postgresql://…` or `sqlite:///data/db.db` | The database, see [Database](#database). Can be given as a file      |
| `BASE_URL`     | `http://…` or `https://…` URL                                                         | Public URL of the instance, as browsers and the app reach it         |
| `SECRET_KEY`   | text of at least 32 bytes                                                             | Signatures and encryption of payment methods. Can be given as a file |

`BASE_URL` must be the address that browsers open, and its scheme decides on the session cookie: `Secure` with `https://`, not with `http://`, which is only meant for a private network. See [network access](./network-access).

Generate a key with `openssl rand -hex 32`, or with a password manager, as letters and digits only: Compose reads some symbols, such as `$`, as its own syntax. Keep it apart from your backups: without it, stored payment methods cannot be decrypted.

## Registration

| Variable       | Default | Allowed values             | Role                                                                                                                                   |
| -------------- | ------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `REGISTRATION` | `open`  | `open`, `invite`, `closed` | `open`: anyone can sign up. `invite`: `INVITE_CODE` or a valid group invitation link is needed. `closed`: no sign-up, even with a link |
| `INVITE_CODE`  | none    | 12 to 128 characters       | Registration code. Required when `REGISTRATION` is `invite`                                                                            |

## E-mail

| Variable    | Default | Format                                              | Role                                |
| ----------- | ------- | --------------------------------------------------- | ----------------------------------- |
| `SMTP_URL`  | none    | `smtp://user:password@host:587` or `smtps://…`      | SMTP server. Can be given as a file |
| `SMTP_FROM` | none    | an address, such as `spendid <noreply@example.com>` | Sender of the e-mails               |

Set both or neither. Without them, no e-mail is sent: addresses are not verified, and a forgotten password is reset by the administrator with [the reset command](./maintenance#reset-a-forgotten-password). With them, a new account confirms its address through the link of an e-mail before it can sign in (the link lasts one hour, and the web app sends another on request), and a forgotten password is reset through an e-mailed link, which signs out every device of the account. The web app never tells that an e-mail could not be sent, as this would reveal which addresses have an account: when none arrives, look for `An e-mail could not be sent.` in the logs of the server. The web app always shows "Forgot password?"; without them, its page tells the user to ask the administrator.

## Server

| Variable             | Default | Min | Max     | Role                                                                                                                                                                      |
| -------------------- | ------- | --- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`               | `3000`  | `1` | `65535` | Port the server listens on. Leave it unset with the Compose files, whose `ports` expect 3000: to serve another port, change the first `3000` of that line, and `BASE_URL` |
| `WEB_URLS`           | empty   |     |         | Additional allowed origins, comma-separated `http(s)://` URLs. Without it, only `BASE_URL` is allowed                                                                     |
| `TRUST_PROXY`        | `false` |     |         | `true` reads the real IP of a client from the last address of `X-Forwarded-For`; set it only [behind a reverse proxy](./reverse-proxy#prepare-spendid)                    |
| `MIN_CLIENT_VERSION` | none    |     |         | Oldest accepted version of the mobile app, as `major.minor.patch` (for example `1.4.0`). Without it, every version passes                                                 |

`SPENDID_BIND_ADDRESS`, also in `.env`, is read by the Compose files and not by the server: it is the address of the machine on which Docker publishes the port, `127.0.0.1` by default. [Network access](./network-access#plain-http-on-a-private-network) says when to change it.

The server answers [CORS](https://fetch.spec.whatwg.org/#http-cors-protocol) to the origin of `BASE_URL` and those of `WEB_URLS`, with credentials: a web client served from one of them can call the API from a browser, and any other origin gets no CORS header. The session cookie only travels between a client and an instance of the same site (the same scheme and registrable domain, such as `app.example.com` and `spendid.example.com`); a client on another site signs in with the bearer token instead.

A write (any method but `GET`, `HEAD` and `OPTIONS`) whose `Origin` is neither that of `BASE_URL` nor one of `WEB_URLS` is refused with 403 `origin_not_allowed`, as is a write that carries the session cookie without an `Origin`. Sign-in, sign-up, password change and reset, and the resend of the verification e-mail are limited per IP address (per /64 network for IPv6) and per account, in the memory of the server; beyond the limit they answer 429 with a `retry-after` header. Behind a reverse proxy, set `TRUST_PROXY` so that the limit counts each client rather than the proxy.

`BETTER_AUTH_TELEMETRY`, read by the authentication library, must stay unset or `false`: the server refuses to start when it turns telemetry on.

The app sends its platform and version in the `x-spendid-client` header (`android/1.4.0`). Below `MIN_CLIENT_VERSION`, the synchronization routes answer 426 `client_too_old` and the app shows "update required" without losing its pending changes. A request without the header (web, scripts) is accepted; a malformed one is refused with 400. The public `GET /v1/server` serves `MIN_CLIENT_VERSION`, with the version, registration mode and limits of the server, to any client, even a too old one.

### Rate limits

Routes that cost the server more are limited the same way, per account and per IP address:

| Requests                                                                                 | Per account       | Per IP address     |
| ---------------------------------------------------------------------------------------- | ----------------- | ------------------ |
| Joins through an invitation link                                                         | 5 per minute      | 20 per minute      |
| Uploads of images: receipt photos and profile photo, counted together                    | 50 per 10 minutes | 150 per 10 minutes |
| Creations of a group                                                                     | 50 per 10 minutes | 150 per 10 minutes |
| Changes of the participant that one is in a group                                        | 50 per 10 minutes | 150 per 10 minutes |
| Batches of changes sent by the synchronization, of 50 changes at most                    | 120 per minute    | 480 per minute     |
| Pages of a group and of its activity: snapshot, changes and activities, counted together | 300 per minute    | 1200 per minute    |
| Reads of the list of groups                                                              | 60 per minute     | 240 per minute     |
| Reads of the balances of a group                                                         | 10 per minute     | 40 per minute      |

These limits are far above normal use: a group that reached every default limit, with all its photos, loads in 123 pages. An app that reaches one while it synchronizes waits for the time that `retry-after` gives, then goes on from where it was. A group beyond 300 pages of 500 rows, possible only on an instance that raises `LIMIT_EXPENSES` or `LIMIT_PHOTOS_PER_EXPENSE`, therefore makes its first load wait, up to a minute after every 300 pages. On an instance behind a reverse proxy without `TRUST_PROXY`, every user shares the limits of a single IP address.

## Database

| Variable             | Default | Min | Role                                                    |
| -------------------- | ------- | --- | ------------------------------------------------------- |
| `DATABASE_URL`       | none    |     | See [Required variables](#required-variables)           |
| `POSTGRES_POOL_SIZE` | `10`    | `1` | Connections of the PostgreSQL pool; ignored with SQLite |

With SQLite, the path follows the file URL form: `sqlite:///data/spendid.db` opens `/data/spendid.db`, on the `/data` volume of the image. The path is absolute and ends with the name of the file; the server creates that file and its missing folders.

::: details Paths on each system

| `DATABASE_URL`                     | Linux and macOS    | Windows                                                |
| ---------------------------------- | ------------------ | ------------------------------------------------------ |
| `sqlite:///data/spendid.db`        | `/data/spendid.db` | `\data\spendid.db`, on the drive of the working folder |
| `sqlite:///C:/data/spendid.db`     | not meant for it   | `C:\data\spendid.db`                                   |
| `sqlite://server/share/spendid.db` | refused            | `\\server\share\spendid.db`, on a network share        |

:::

A relative path (`sqlite:spendid.db`), a path that ends with `/` and, on Linux and macOS, a host other than `localhost` are refused: the server stops and names `DATABASE_URL`, without its value. It also stops when the file cannot be created or opened. Write a space as `%20`.

The server creates its tables itself: at each start, before it accepts requests, it applies the migrations that the database lacks, so an empty database and an upgrade need no step of their own. When a migration fails, none of them is kept and the server stops with an error; it also refuses to start when a migration already applied was changed. With PostgreSQL, two servers started at the same time wait for each other and apply each migration once.

## Storage and limits

| Variable                    | Default       | Min | Max       | Role                                        |
| --------------------------- | ------------- | --- | --------- | ------------------------------------------- |
| `STORAGE_DIR`               | `/data/media` |     |           | Folder of the attachments and photos        |
| `LIMIT_PARTICIPANTS`        | `100`         | `1` | `1000`    | Participants per group, and members         |
| `LIMIT_EXPENSES`            | `10000`       | `1` | `1000000` | Expenses per group                          |
| `LIMIT_PHOTOS_PER_EXPENSE`  | `5`           | `1` | `20`      | Photos per expense                          |
| `LIMIT_PHOTO_MB`            | `5`           | `1` | `20`      | Size of a photo, in MiB                     |
| `EVENT_STREAMS_PER_ACCOUNT` | `10`          | `1` | `100`     | Event streams an account holds open at once |
| `IMAGE_ENCODES`             | `2`           | `1` | `16`      | Images re-encoded at once                   |

Each device of an account holds one event stream, which tells it when a group changes. Opening one stream more than `EVENT_STREAMS_PER_ACCOUNT` ends the oldest one, whose device waits a minute before it reconnects.

The server re-encodes every uploaded image, receipt photo or profile photo, before it stores it, and decoding the largest accepted image takes up to about 530 MiB. It re-encodes at most `IMAGE_ENCODES` images at once, and the other uploads wait their turn: lower it to 1 on a server with little memory, raise it on one with memory and cores to spare.

At most 16 uploads are in progress at once, 2 per account, those that wait included. The server answers one more with 429 and a `retry-after` header, before it reads the image, and gives up an image that takes more than 2 minutes to arrive. The images being uploaded are held in memory: up to 16 times `LIMIT_PHOTO_MB`, and possibly more.

The Compose files, and the [backup service](./backup#back-up-every-day), set `STORAGE_DIR` to `/data/media`, so a value in `.env` has no effect there. To keep the photos elsewhere, mount a volume on `/data/media` in both the `spendid` and `backup` services, writable by the user `65532`. With the image and your own setup, keep `STORAGE_DIR` under `/data`, the volume: a folder elsewhere is lost when the container is recreated.

A value above its maximum stops the startup, with a message that names the variable and its maximum (`LIMIT_EXPENSES must be at most 1000000.`). The maximums keep the balance of a group below 2^63.

A group holds at most 1000 categories, on every instance: no variable changes this limit. Creating one more is refused, and `GET /v1/server` serves it with the limits above.

Every route takes a body of at most 1 MiB, or the size of its photo. A reverse proxy in front of the server must let the largest photo through: see [request bodies](./reverse-proxy#request-bodies).

`SPENDID_MEMORY`, also in `.env`, is read by the Compose files and not by the server: it is the most memory that Docker gives to the server, `2g` by default. Beyond it, Docker stops the server and starts it again. Two of the largest images re-encoded at the same time, the default of `IMAGE_ENCODES`, take the server to about 1.2 GiB, which leaves room for the images being uploaded and the rest of its work. **Raise it if you raise `IMAGE_ENCODES` or `LIMIT_PHOTO_MB`**, for example with `SPENDID_MEMORY=4g`.

## Logs

| Variable    | Default | Allowed values                                        | Role                               |
| ----------- | ------- | ----------------------------------------------------- | ---------------------------------- |
| `LOG_LEVEL` | `info`  | `trace`, `debug`, `info`, `warning`, `error`, `fatal` | Lowest level written to the output |

Logs go to the standard output, without personal data or amounts. With `NODE_ENV=production`, as in the Docker image, they are JSON lines, one object per line. Otherwise, as with `bun run dev`, they are colored text, one line per event with its fields as `name=value`. The `debug` level adds the steps of the server: configuration read, database opened, migrations, one line per request (method, route pattern, status and duration, never the path, query or body) and the stages of the shutdown. The values of fields that can carry a secret (passwords, tokens, cookies, payment methods, e-mail addresses, phone numbers, database and SMTP URLs) are replaced by `[masked]`, at any depth. So are the `detail`, `where`, `internalQuery` and `hint` of a logged error, where the database quotes row values.

## Push notifications

spendid sends no push notification yet: these variables are checked at startup, and nothing else reads them so far.

| Variable               | Default | Role                                                                       |
| ---------------------- | ------- | -------------------------------------------------------------------------- |
| `PUSH_WEBPUSH`         | `false` | `true` will enable Web Push                                                |
| `PUSH_UNIFIEDPUSH`     | `false` | `true` will enable UnifiedPush                                             |
| `PUSH_FCM_RELAY_URL`   | none    | `https://` URL of a relay that forwards to FCM (the project's or your own) |
| `PUSH_FCM_RELAY_TOKEN` | none    | Token the relay expects. Set it together with `PUSH_FCM_RELAY_URL`         |

## Secrets as files

`SECRET_KEY`, `SECRET_KEY_PREVIOUS`, `DATABASE_URL` (it carries the database password) and `SMTP_URL` can be given as a file, which keeps them out of the environment of the container. Set `<NAME>_FILE` to the path of a file instead of the variable itself; the content of the file, without its final line break, is the value. Giving both a variable and its `_FILE` is refused.

```yaml
services:
  spendid:
    environment:
      SECRET_KEY_FILE: /run/secrets/spendid_secret_key
    secrets:
      - spendid_secret_key

secrets:
  spendid_secret_key:
    file: ./secret_key.txt
```

The Compose file of [PostgreSQL](./postgresql) gives these values as variables. To give them as files instead, create the files `secrets/secret_key`, `secrets/postgres_password` and `secrets/database_url` (`postgres://spendid:<password>@postgres:5432/spendid`), empty `SECRET_KEY` and `POSTGRES_PASSWORD` in `.env`, then give the services of `compose.yaml` the `_FILE` variables in place of `DATABASE_URL` and `POSTGRES_PASSWORD`:

```yaml
services:
  spendid:
    environment:
      DATABASE_URL_FILE: /run/secrets/database_url
      SECRET_KEY_FILE: /run/secrets/secret_key
    secrets:
      - database_url
      - secret_key
  postgres:
    environment:
      POSTGRES_PASSWORD_FILE: /run/secrets/postgres_password
    secrets:
      - postgres_password

secrets:
  database_url:
    file: ./secrets/database_url
  secret_key:
    file: ./secrets/secret_key
  postgres_password:
    file: ./secrets/postgres_password
```

The server runs as an unprivileged user (`65532`) and Docker hands it each file with its permissions on your machine: make the files readable by all (`chmod 644`), inside a folder that only you can enter (`chmod 700`). If you added the [backup service](./backup#back-up-every-day), give it `DATABASE_URL_FILE` and the `database_url` secret too. After a change to the content of a file only, run `docker compose up --detach --wait --force-recreate`.

## Version of the secret key

| Variable              | Default | Min | Max     | Role                                                                                                                      |
| --------------------- | ------- | --- | ------- | ------------------------------------------------------------------------------------------------------------------------- |
| `SECRET_KEY_VERSION`  | `1`     | `1` | `32767` | Version of the key of the payment methods that `SECRET_KEY` encrypts                                                      |
| `SECRET_KEY_PREVIOUS` | none    |     |         | During a rotation only: the secret of the version before, at least 32 bytes, used only to decrypt. Can be given as a file |

[Rotate the secret key](./maintenance#rotate-the-secret-key) explains how to replace it, step by step.

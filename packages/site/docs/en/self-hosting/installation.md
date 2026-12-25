# Installation

spendid is in development and nothing is released yet:

- **No image is published.** You build it from the sources, which takes a minute or two.
- **The web app is incomplete, and there is no mobile app yet.** What you install is the server, its [API](../api/reference) and the web app, which the server serves at the root of the instance.
- Until the first release, an update may require a new database. Do not rely on it for data you cannot lose.

## Prerequisites

- A Linux machine, amd64 or arm64, with Docker Engine 25 or newer and its Compose plugin.
- `git`, `openssl` and `curl`.

The commands below use `docker` without `sudo`: add `sudo` if your user is not in the `docker` group.

## Build the image

Get the sources:

<!-- not-run-in-ci -->

```sh
git clone https://github.com/spendid-app/spendid.git
cd spendid
```

Build the image under the name the Compose files expect, so that nothing is downloaded from a registry, then move to the folder of those files. Every other command of this page runs from there. The build also compiles the web app, and the image holds it: no other container serves it.

```sh
docker build --file docker/Dockerfile --tag ghcr.io/spendid-app/spendid:0.1.0 .
cd docker
```

Two Compose files are provided. Pick one: [SQLite or PostgreSQL](./operations#sqlite-or-postgresql) explains the choice, and there is no automatic migration from one to the other.

## Install with SQLite

`compose.minimal.yaml` starts one container, with the database and the media on the `spendid-data` volume. Its three required variables are in `minimal.env`: generate a secret key into it.

```sh
sed -i "s|^SECRET_KEY=.*|SECRET_KEY=$(openssl rand -base64 48)|" minimal.env
```

Keep a copy of that key apart from your [backups](./backup#what-to-back-up). `BASE_URL` is `http://localhost:3000`, which suits a trial: before other devices use the instance, set it to the address they open, such as `http://192.168.1.10:3000` on a private network or `https://spendid.example.com` (see [network access](./network-access)).

Start the server and check that it answers, then that it serves the web app:

```sh
docker compose --file compose.minimal.yaml up --detach --wait
curl --fail http://localhost:3000/health
curl --fail --silent --show-error http://localhost:3000/ | grep --quiet '<div id="app"'
```

The web app opens at `http://localhost:3000` in a browser, or at your `BASE_URL`.

Create the first account, keep the session token the server answers with, and read the profile back:

```sh
token="$(curl --fail --silent --show-error --dump-header - --output /dev/null \
  --header "Content-Type: application/json" \
  --data '{"email":"alice@example.org","password":"correct horse battery staple","name":"Alice"}' \
  http://localhost:3000/auth/sign-up/email | tr -d '\r' | sed -n 's/^set-auth-token: //Ip')"
curl --fail --header "Authorization: Bearer $token" http://localhost:3000/v1/users/me
```

Use your own address and password. To stop the server, keeping its data:

```sh
docker compose --file compose.minimal.yaml down
```

::: danger
`down --volumes` deletes the volumes, and with them every account, group and photo.
:::

## Install with PostgreSQL

`compose.yaml` starts the server and PostgreSQL 19. The database is on the `pgdata` volume, the media on `spendid-data`. The password of the database, its URL and the secret key are [files](./configuration#secrets-as-files) of `docker/secrets/`, which git ignores; every other variable is in `complete.env`.

Create the three secrets:

```sh
mkdir -m 700 secrets
openssl rand -base64 48 > secrets/secret_key
openssl rand -hex 32 > secrets/postgres_password
printf 'postgres://spendid:%s@postgres:5432/spendid' "$(cat secrets/postgres_password)" > secrets/database_url
chmod 644 secrets/*
```

The server runs as an unprivileged user (`65532`) and Docker hands it each file with its permissions on your machine, hence files readable by all inside a folder only you can enter. Keep a copy of `secrets/secret_key` apart from your backups.

Set the public URL of your instance in `complete.env` (`http://localhost:3000` suits a trial):

```sh
sed -i "s|^BASE_URL=.*|BASE_URL=http://localhost:3000|" complete.env
```

Start both containers, check that the server answers, and create the first account:

```sh
docker compose --file compose.yaml up --detach --wait
curl --fail http://localhost:3000/health
token="$(curl --fail --silent --show-error --dump-header - --output /dev/null \
  --header "Content-Type: application/json" \
  --data '{"email":"alice@example.org","password":"correct horse battery staple","name":"Alice"}' \
  http://localhost:3000/auth/sign-up/email | tr -d '\r' | sed -n 's/^set-auth-token: //Ip')"
curl --fail --header "Authorization: Bearer $token" http://localhost:3000/v1/users/me
```

To stop them, keeping their data:

```sh
docker compose --file compose.yaml down
```

The PostgreSQL password is only read when the database is first created: changing `secrets/postgres_password` later does not change the password of an existing database.

Both Compose files belong to the same project and use the same `spendid-data` volume: run only one of them on a machine.

## Before opening the instance to others

- Choose how they reach it: [network access](./network-access) covers a private network, Tailscale and a Cloudflare tunnel. With a domain of your own, put a [reverse proxy](./reverse-proxy) with HTTPS in front of it, and see [behind a reverse proxy](./operations#behind-a-reverse-proxy).
- Anyone who reaches the server can sign up: set [`REGISTRATION`](./configuration#registration) to `invite` or `closed`.
- Configure [e-mail](./configuration#e-mail) if you want verified addresses and password resets.
- Set up [backups](./backup), and test a restore.

After a change to an env file, `docker compose --file <file> up --detach` recreates the container with it.

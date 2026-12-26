# Install with PostgreSQL

Two containers, the server and its PostgreSQL 19 database, for an instance with many users. For a family or a small team, the [quick start](./quick-start) with SQLite is simpler: see [how to choose](./#sqlite-or-postgresql).

You need the same machine as for the quick start: Linux, amd64 or arm64, with Docker Engine 25 or newer and its Compose plugin.

## 1. Download the files

```sh
mkdir spendid
cd spendid
curl --fail --silent --show-error --location --output compose.yaml \
  https://raw.githubusercontent.com/spendid-app/spendid/v0.1.0/docker/compose.yaml
curl --fail --silent --show-error --location --output complete.env \
  https://raw.githubusercontent.com/spendid-app/spendid/v0.1.0/docker/complete.env
```

Run every other command from this folder. The [Compose files](./compose-files#with-postgresql) page shows both files.

## 2. Create the secrets

The secret key, the password of the database and its URL are [files](./configuration#secrets-as-files) of the `secrets` folder:

```sh
mkdir -m 700 secrets
openssl rand -base64 48 > secrets/secret_key
openssl rand -hex 32 > secrets/postgres_password
printf 'postgres://spendid:%s@postgres:5432/spendid' "$(cat secrets/postgres_password)" > secrets/database_url
chmod 644 secrets/*
```

Keep a copy of `secrets/secret_key` in a password manager.

The server runs as an unprivileged user (`65532`) and Docker hands it each file with its permissions on your machine: the files are readable by all, inside a folder that only you can enter.

## 3. Set the address

`BASE_URL`, in `complete.env`, is the address that you will type in the browser. Give it the one you want, `http://localhost:3000` for a trial on this same machine:

```sh
sed -i "s|^BASE_URL=.*|BASE_URL=http://localhost:3000|" complete.env
```

## 4. Start the server

```sh
docker compose up --detach --wait
```

Check that the server reaches its database:

```sh
curl --fail http://localhost:3000/ready
```

## 5. Create your account

Open your address in a browser and choose **No account yet? Sign up**. Then follow [the end of the quick start](./quick-start#then), your settings being in `complete.env`.

`docker compose down` stops both containers and keeps their data.

::: warning
PostgreSQL reads its password only when it creates the database: changing `secrets/postgres_password` later does not change the password of an existing one.
:::

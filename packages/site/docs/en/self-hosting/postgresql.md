# Install with PostgreSQL

Two containers, the server and its PostgreSQL 19 database, for an instance with many users. For a family or a small team, the [quick start](./quick-start) with SQLite is simpler: see [how to choose](./#sqlite-or-postgresql).

You need the same machine as for the quick start: Linux, amd64 or arm64, with Docker Engine 25 or newer and its Compose plugin.

::: warning
Do not follow this page on a machine that already runs the SQLite instance of the quick start: both belong to the Compose project `spendid` and share the volume of the photos. The accounts would seem lost, and the server would set the photos aside, then erase them a month later. There is no [migration](./#sqlite-or-postgresql) from SQLite to PostgreSQL.
:::

## 1. Create the two files

Create a folder named `spendid`, only for this instance, and put two files in it.

`compose.yaml` ([on GitHub](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/compose.yaml)):

::: code-group

<<< ../../../../../docker/compose.yaml{yaml} [compose.yaml]

:::

`.env` lists the [variables](./configuration) of the server ([on GitHub](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/complete.env)). An empty one counts as unset:

::: code-group

<<< ../../../../../docker/complete.env{ini} [.env]

:::

Run every command of this page from this folder.

## 2. Set the password and the secret key

In `.env`, give two variables a long random value of letters and digits, a different one each:

- `POSTGRES_PASSWORD`, the password of the database. Compose puts it in the address of the database, so use no other character.
- `SECRET_KEY`, which protects the sessions and the payment methods. Keep a copy of it in a password manager.

Each looks like `k7Qm2xVd…9aLp`, with 64 characters. A password manager can generate them, or the command `openssl rand -hex 32`.

`.env` has no `DATABASE_URL`: `compose.yaml` builds this address of the database from `POSTGRES_PASSWORD`. To use a PostgreSQL server that you already run, write its address there, then remove the `postgres` service and the `depends_on` lines that name it.

`.env` now holds secrets: let only your account read it (`chmod 600 .env`).

## 3. Set the address

`BASE_URL`, in `.env`, is the address that you will type in the browser. Keep `http://localhost:3000` for a trial on this same machine, or give it the address you want. To open the instance from another device of your network, such as a phone, also set `SPENDID_BIND_ADDRESS=0.0.0.0`: when it is empty, only the machine itself reaches the server.

## 4. Start the server

::: warning
On a machine that the internet reaches, such as a rented server, do not set `SPENDID_BIND_ADDRESS` to `0.0.0.0`: it would open port 3000 to everyone, as a firewall such as `ufw` does not stop a port that Docker publishes. [Network access](./network-access) shows other ways to reach the instance from your devices.
:::

```sh
docker compose up --detach --wait
```

Check that the server reaches its database:

```sh
curl --fail http://localhost:3000/ready
```

## 5. Create your account

Open your address in a browser and choose **No account yet? Sign up**. Then follow [the end of the quick start](./quick-start#then).

`docker compose down` stops both containers and keeps their data.

::: warning
PostgreSQL reads its password only when it creates the database: changing `POSTGRES_PASSWORD` later does not change the password of an existing one.
:::

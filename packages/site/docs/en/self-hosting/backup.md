# Backup and restore

The commands below run from the `docker/` folder of the sources, as in the [installation](./installation).

## What to back up

| What               | Where it is                                                                      | How                                     |
| ------------------ | -------------------------------------------------------------------------------- | --------------------------------------- |
| The database       | SQLite: `/data/spendid.db` on `spendid-data`. PostgreSQL: the `pgdata` volume    | `VACUUM INTO` (SQLite) or `pg_dump -Fc` |
| The media          | `/data/media` on `spendid-data` (`STORAGE_DIR`): receipt photos, profile photos  | an archive of the folder                |
| The secret key     | `SECRET_KEY` in `minimal.env`, or `secrets/secret_key`                           | by hand, **apart from the other two**   |
| Your configuration | `minimal.env` or `complete.env`, the other files of `secrets/`, the proxy config | by hand, when you change it             |

- **The secret key** encrypts the payment methods. A backup restored without it keeps everything else, but no payment method can be read again and every device signs in again. Keep it in a password manager, not next to the backups: whoever holds both can read the payment methods. Keep `SECRET_KEY_VERSION` with it if you ever [rotated the key](./configuration#rotating-the-secret-key).
- **Never copy the SQLite file** of a running server: part of the last writes is still in `spendid.db-wal`, and a copy taken during a write can be corrupted.
- **Take the database first, then the media.** A photo uploaded between the two is then an extra file, which the server removes by itself a day later. In the other order, the database would name a photo that the archive lacks.
- The JSON export of a group is a feature for its members, not a backup: it holds no account and no payment method.

## Back up SQLite

The server keeps running. `VACUUM INTO` writes a consistent copy of the database, which the image sends to the standard output:

```sh
backup="$HOME/spendid-backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p -m 700 "$backup"
docker compose --file compose.minimal.yaml exec -T spendid bun -e '
  import { Database } from "bun:sqlite";
  import { rmSync } from "node:fs";

  const copy = "/tmp/spendid-backup.db";
  rmSync(copy, { force: true });
  const database = new Database("/data/spendid.db");
  database.run("PRAGMA busy_timeout = 5000");
  database.run("VACUUM INTO ?", [copy]);
  database.close();
  await Bun.write(Bun.stdout, Bun.file(copy));
  rmSync(copy);
' > "$backup/spendid.db"
docker compose --file compose.minimal.yaml exec -T spendid \
  sh -c 'mkdir -p /data/media && tar -C /data -cf - media' > "$backup/media.tar"
```

## Back up PostgreSQL

The server keeps running:

```sh
backup="$HOME/spendid-backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p -m 700 "$backup"
docker compose --file compose.yaml exec -T postgres \
  pg_dump --username=spendid --format=custom spendid > "$backup/spendid.dump"
docker compose --file compose.yaml exec -T spendid \
  sh -c 'mkdir -p /data/media && tar -C /data -cf - media' > "$backup/media.tar"
```

## Schedule it

Put the commands of your database in a script that starts with `set -eu`, so that a failed step stops it with an error, and run it with cron from the `docker/` folder, for example every night:

```txt
30 3 * * * cd /srv/spendid/docker && sh /srv/spendid-backup.sh >> /var/log/spendid-backup.log 2>&1
```

Then copy the backups to another machine, remove the old ones according to the retention you want, and check that the job still runs: the log says when it fails. The backups hold the personal data of your users: protect them as you protect the server.

## Restore

You need the backup, the `SECRET_KEY` of the instance and an image of spendid **of the same version or a newer one**: the server applies the newer migrations when it starts, and never goes back.

On a new machine, first follow the [installation](./installation) without starting the server, and put the saved secret key in `minimal.env` or `secrets/secret_key` instead of generating one. A backup taken before a [key rotation](./configuration#rotating-the-secret-key) needs the former secret in `SECRET_KEY_PREVIOUS`.

Neither procedure deletes anything: the current database and media are set aside, so that you can come back to them.

Choose the backup to restore:

<!-- not-run-in-ci -->

```sh
backup="$HOME/spendid-backups/20260101-033000"
```

### Restore SQLite

Stop the server:

```sh
docker compose --file compose.minimal.yaml stop spendid
```

Set the current data aside. The `-wal` and `-shm` files go with the database: left in place, they would be applied to the restored one.

```sh
docker compose --file compose.minimal.yaml run --rm --no-deps -T --user 0 --entrypoint sh spendid -c '
  old="/data/before-restore-$(date +%s)"
  mkdir "$old"
  for item in /data/spendid.db /data/spendid.db-wal /data/spendid.db-shm /data/media; do
    if [ -e "$item" ]; then mv "$item" "$old/"; fi
  done'
```

Put the database and the media of the backup back, owned by the user of the server, then start it:

```sh
docker compose --file compose.minimal.yaml run --rm --no-deps -T --user 0 --entrypoint sh spendid \
  -c 'cat > /data/spendid.db && chown 65532:65532 /data/spendid.db' < "$backup/spendid.db"
docker compose --file compose.minimal.yaml run --rm --no-deps -T --user 0 --entrypoint sh spendid \
  -c 'tar -C /data -xf - && chown -R 65532:65532 /data/media' < "$backup/media.tar"
docker compose --file compose.minimal.yaml up --detach --wait
```

Once the instance is [checked](#test-your-restores), delete the data set aside:

<!-- not-run-in-ci -->

```sh
docker compose --file compose.minimal.yaml exec --user 0 spendid sh -c 'rm -r /data/before-restore-*'
```

### Restore PostgreSQL

Stop the server, keep PostgreSQL running, and set the current database aside under another name:

```sh
docker compose --file compose.yaml up --detach --wait postgres
docker compose --file compose.yaml stop spendid
docker compose --file compose.yaml exec -T postgres psql --username=spendid --dbname=postgres --set=ON_ERROR_STOP=1 \
  --command="ALTER DATABASE spendid RENAME TO spendid_before_restore_$(date +%s)" \
  --command="CREATE DATABASE spendid"
```

Restore the dump into the new, empty database:

```sh
docker compose --file compose.yaml exec -T postgres \
  pg_restore --username=spendid --dbname=spendid --exit-on-error --single-transaction < "$backup/spendid.dump"
```

Set the current media aside, put those of the backup back, then start the server:

```sh
docker compose --file compose.yaml run --rm --no-deps -T --user 0 --entrypoint sh spendid -c '
  if [ -e /data/media ]; then mv /data/media "/data/media-before-restore-$(date +%s)"; fi
  tar -C /data -xf - && chown -R 65532:65532 /data/media' < "$backup/media.tar"
docker compose --file compose.yaml up --detach --wait
```

Once the instance is [checked](#test-your-restores), delete what was set aside, with the names that `psql --list` and the volume show:

<!-- not-run-in-ci -->

```sh
docker compose --file compose.yaml exec postgres psql --username=spendid --dbname=postgres --list
docker compose --file compose.yaml exec postgres dropdb --username=spendid spendid_before_restore_1767225600
docker compose --file compose.yaml exec --user 0 spendid sh -c 'rm -r /data/media-before-restore-*'
```

## Test your restores

A backup that was never restored may not work. From time to time, restore the latest one on another machine, without `SMTP_URL` and `SMTP_FROM` so that it sends no e-mail, and check that:

1. `curl --fail http://localhost:3000/health` answers `{"status":"ok"}`;
2. you can sign in with an existing account;
3. `GET /v1/groups` lists your groups, and `GET /v1/groups/{groupId}/balances` their balances;
4. a receipt photo downloads (`GET /v1/groups/{groupId}/expenses/{expenseId}/attachments/{mediaId}`);
5. `GET /v1/users/me/payment-methods` shows no payment method with `"unreadable": true`, which proves that you kept the right secret key.

The routes are in the [API reference](../api/reference).

## After a restore

Everything written after the backup is gone: accounts, groups, expenses, photos. The account side goes back too:

- a session opened since the backup is no longer valid: its device signs in again;
- a session signed out since the backup is **valid again**, as is an invitation link revoked since then, and a former password;
- an account or a group deleted since then is back.

Check the changes you made to access since the backup, and make them again.

**Synchronization needs no step.** A restored log can end before what a client already saw, and new writes then reuse numbers it knows. Each log entry has a random identifier, `entryId`, and a client sends the one it holds, `sinceEntryId`, with `since` to <a target="_blank" href="../api/explorer#tag/synchronization/GET/groups/{groupId}/changes" v-pre><code>GET /v1/groups/{groupId}/changes</code></a>. When the log has no entry at that number, or one with another identifier, the server answers `resetRequired`: the client reloads the group from its snapshot, then sends its pending changes again.

# Backup and restore

The commands below run from the `docker/` folder of the sources, as in the [installation](./installation). Those that archive or restore the media assume the default folder, `/data/media`: with another `STORAGE_DIR`, put its path in them.

## What to back up

| What               | Where it is                                                                      | How                                          |
| ------------------ | -------------------------------------------------------------------------------- | -------------------------------------------- |
| The database       | SQLite: `/data/spendid.db` on `spendid-data`. PostgreSQL: the `pgdata` volume    | the backup command (SQLite) or `pg_dump -Fc` |
| The media          | `/data/media` on `spendid-data` (`STORAGE_DIR`): receipt photos, profile photos  | an archive of the folder                     |
| The secret key     | `SECRET_KEY` in `minimal.env`, or `secrets/secret_key`                           | by hand, **apart from the other two**        |
| Your configuration | `minimal.env` or `complete.env`, the other files of `secrets/`, the proxy config | by hand, when you change it                  |

- **The secret key** encrypts the payment methods. A backup restored without it keeps everything else, but no payment method can be read again and every device signs in again. Keep it in a password manager, not next to the backups: whoever holds both can read the payment methods. Keep `SECRET_KEY_VERSION` with it if you ever [rotated the key](./configuration#rotating-the-secret-key).
- **Never copy the SQLite file** of a running server: part of the last writes is still in `spendid.db-wal`, and a copy taken during a write can be corrupted.
- **Take the database first, then the media.** A photo uploaded between the two is then an extra file, which the server [sets aside](#photos-set-aside) by itself after a day. In the other order, the database would name a photo that the archive lacks.
- The JSON export of a group is a feature for its members, not a backup: it holds no account and no payment method.

## Photos set aside

Once a day, the server moves each file of the media folder that is older than a day and that the database does not name to `quarantine/`, a subfolder of the media folder, and logs a warning with their number. A file the database names again is put back, with another warning. A file is erased 30 days after it was moved there. The quarantine is in the archives of the media, as the rest of the folder.

So a server started on an empty or wrong database, or on one older than the media folder, does not erase the photos at once. **Those warnings after a restore or a configuration change, or photos that no longer show, call for a check within 30 days:** start the server again on the right database, and its next daily run at the latest puts the photos back. Photos whose absence nobody notices for 30 days are lost.

## Back up SQLite

The server keeps running. Its backup command writes a consistent copy of the database with `VACUUM INTO`, readable by its owner only; it refuses to replace a file that exists. Write the copy inside the container, then take it out:

```sh
backup="$HOME/spendid-backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p -m 700 "$backup"
docker compose --file compose.minimal.yaml exec -T spendid bun src/backup-sqlite.ts /tmp/spendid-backup.db
docker compose --file compose.minimal.yaml cp spendid:/tmp/spendid-backup.db "$backup/spendid.db"
docker compose --file compose.minimal.yaml exec -T spendid bun --eval 'await Bun.file("/tmp/spendid-backup.db").delete()'
docker compose --file compose.minimal.yaml exec -T spendid \
  sh -c 'mkdir -p /data/media && tar -C /data -cf - media' > "$backup/media.tar"
```

The first three `docker compose` commands also work with the distroless image; the archive of the media needs the default one. The command exits with code 1 and says why when the copy fails, and on a PostgreSQL database.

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

Both Compose files have a `backup` service, off by default, that backs up the database then the media every day:

```sh
docker compose --file compose.minimal.yaml --profile backup up --detach --wait
```

With `compose.yaml`, use the same command with `--file compose.yaml`. The service reads `backup.env`, where an empty variable takes its default:

| Variable                | Default | Role                                                                    |
| ----------------------- | ------- | ----------------------------------------------------------------------- |
| `BACKUP_TIME`           | `03:30` | Time of day of the backup, `HH:MM`                                      |
| `BACKUP_RETENTION_DAYS` | `14`    | Days a backup is kept; older ones are removed after a successful backup |
| `TZ`                    | UTC     | Time zone of `BACKUP_TIME`, such as `Europe/Paris`                      |

- **What it writes.** Each backup is a folder of the `backups` volume named after its date, `20261203-033000`, with `spendid.db` (SQLite) or `spendid.dump` (PostgreSQL) and `media.tar`: the layout of the commands above, so that the [restore](#restore) is the same. The files are readable by their owner only. **`SECRET_KEY` is not in them**: keep it apart, as said [above](#what-to-back-up).
- **Which image.** With SQLite, the service runs the backup command in the default spendid image, the tag of the server; it needs a shell, which the distroless variant lacks: with `SPENDID_TAG` on a distroless tag, set `SPENDID_BACKUP_TAG` to the default tag of the same version. With PostgreSQL, it runs `pg_dump --format=custom` in the `postgres` image of the database, pinned by digest. It installs nothing and runs the script `docker/backup.sh`, mounted read-only. With SQLite, the `DATABASE_URL` of the service, in `compose.minimal.yaml`, must name the same file as `minimal.env`.
- **Which media folder.** At each start, the server writes the folder of its `STORAGE_DIR` into `/data/storage-dir` (`STORAGE_DIR_RECORD`, set by the Compose files), and the service archives that folder: it receives none of the settings or secrets of the server. After a change of `STORAGE_DIR`, restart the server. The backup fails when nothing is recorded yet, when the folder is outside of `/data`, or when it does not exist, unless it is the default one, which is only created by the first photo: with another folder, backups fail until then.
- **When it fails.** The error is in its logs (`docker compose --file <file> logs backup`), the service turns `unhealthy` in `docker compose --file <file> ps` until a backup succeeds, and nothing is removed: a folder named after a date is always complete, and the older ones stay.

Run a backup at once, to test the service or before an update; it exits with code 1 when it fails:

```sh
docker compose --file compose.minimal.yaml --profile backup run --rm backup once
```

Then copy the backups to another machine, for example every day after `BACKUP_TIME`. While the service runs, `docker compose cp` takes a folder out of the volume:

<!-- not-run-in-ci -->

```sh
docker compose --file compose.minimal.yaml --profile backup cp backup:/backups/20261203-033000 "$HOME/spendid-backups/"
```

The backups hold the personal data of your users: protect them as you protect the server. To run the commands of the previous sections from cron instead, put them in a script that starts with `set -eu`, so that a failed step stops it with an error.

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

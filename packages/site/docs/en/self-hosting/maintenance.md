# Updates and maintenance

Run the commands of this page from the folder of your `compose.yaml`.

## Change a setting

Edit `.env` ([every variable](./configuration)), then recreate the container:

```sh
docker compose up --detach --wait
```

## Update

1. [Back up](./backup) your instance: **there is no downgrade**.
2. In `compose.yaml`, replace the version in the line `image: ghcr.io/spendid-app/spendid:${SPENDID_TAG:-0.1.0}` with the new one. With SQLite, the [backup service](./backup#back-up-every-day) has such a line too.

   If `.env` sets `SPENDID_TAG` or `SPENDID_BACKUP_TAG`, it wins over `compose.yaml`: change the version there.

   If the [release](https://github.com/spendid-app/spendid/releases) says that the Compose file or the backup script changed, take those of the tag `vX.Y.Z`, from the `docker/` folder of the repository, and keep your own changes: above all the `ports` line, as the file of the repository publishes port 3000 on every address, and the block of the backup service.

3. Download the image and recreate the server:

   ```sh
   docker compose up --detach --wait
   ```

4. Check the version that it answers:

   ```sh
   curl --fail http://localhost:3000/v1/server
   ```

Your `.env` stays as it is: a variable that it lacks takes its default.

The server applies the missing database migrations when it starts, in one transaction: if one fails, the database is left as it was and the server stops with an error. To go back, [restore the backup](./backup#restore) taken before the update, with the former version.

## Reset a forgotten password

Without [e-mail](./configuration#e-mail), a user who forgot their password cannot reset it alone. Give the account a new one, while the server runs:

```sh
docker compose exec spendid bun src/commands/reset-password.ts alice@example.org
```

The command asks for the new password twice, without showing it, then signs the account out of every device. The password has 10 to 128 characters, as for a sign-up. Hand it to its owner through a channel you trust.

A script writes the password on the standard input instead, as the first line. Never put it on the command line, where it would stay in the shell history:

```sh
docker compose exec --no-TTY spendid bun src/commands/reset-password.ts alice@example.org < new-password.txt
```

The command exits with code 0. An unknown address, a refused password or a database that the server has not migrated yet ends with a message and code 1. The logs get the identifier of the account and the number of sessions revoked, never the password or the address.

## Health and logs

- **Logs**: `docker compose logs spendid`, as JSON lines without personal data or amounts. [`LOG_LEVEL`](./configuration#logs) sets how much is written. Docker keeps them without limit unless its logging driver is configured to rotate them.
- **`GET /health`** answers `{"status":"ok"}` while the process is alive. It does not check the database. The image has a health check that calls it.
- **`GET /ready`** answers 200 `{"status":"ready"}` when the database answers within 5 seconds and has every migration of the server applied, and 503 `{"status":"unavailable"}` otherwise. The cause is written in the logs only. Point a load balancer or an orchestrator at it, every few seconds at most, since each call queries the database.

The server runs its own daily tasks: it purges data past its retention, [sets aside](./backup#photos-set-aside) the photos that nothing references, and deletes the accounts and empty groups that are due. Only the [backups](./backup#back-up-every-day) are yours to add.

## Stop the server

`docker compose stop` and `docker compose down` send `SIGTERM`: the server stops accepting requests, closes the open real-time streams, waits for the requests in progress, closes the database, then exits with code 0. The data stays on the volumes, unless you add `--volumes`.

## Rotate the secret key

Each payment method keeps the version of the key that encrypted it. To replace `SECRET_KEY`, for example after it leaked:

1. In `.env`, set `SECRET_KEY_PREVIOUS` to the current secret, `SECRET_KEY` to a new one, and raise `SECRET_KEY_VERSION` by one (`2` the first time).
2. Recreate the server. It encrypts with the new key and still reads the payment methods of the old one:

   ```sh
   docker compose up --detach --wait --force-recreate
   ```

3. Move every payment method to the new key:

   ```sh
   docker compose exec spendid bun src/commands/reencrypt-payment-methods.ts
   ```

   The command logs how many it moved. It also checks that those already on the new key decrypt, so that a `SECRET_KEY` changed without a new `SECRET_KEY_VERSION` does not go unnoticed. A payment method it cannot read is left as it is and named by its identifier, with its cause; the command then exits with code 1.

4. Remove `SECRET_KEY_PREVIOUS`, and recreate the server again.

Changing `SECRET_KEY` signs every session out, since it also signs them: every device signs in again. Finish one rotation before starting the next: the server reads only the current version and the one before. A backup made before the rotation needs the old secret to restore its payment methods.

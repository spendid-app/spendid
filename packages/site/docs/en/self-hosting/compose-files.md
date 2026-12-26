# Compose files

The files of an instance, as they are in the `docker/` folder of the repository at version 0.1.0. Take one of the two sets, never both on the same machine: they belong to the same project, `spendid`, and share the `spendid-data` volume.

## With SQLite

One container, the database and the media on the `spendid-data` volume. The [compose.minimal.yaml](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/compose.minimal.yaml) file:

<<< ../../../../../docker/compose.minimal.yaml{yaml}

Its three required variables are in [minimal.env](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/minimal.env). Any other [variable](./configuration) can be added to it:

<<< ../../../../../docker/minimal.env{ini}

## With PostgreSQL

The server and PostgreSQL 19, the database on the `pgdata` volume and the media on `spendid-data`. The [compose.yaml](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/compose.yaml) file:

<<< ../../../../../docker/compose.yaml{yaml}

The database URL, the database password and the secret key are files of `secrets/`. Every other variable is in [complete.env](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/complete.env), where an empty one counts as unset. Leave `DATABASE_URL` and `SECRET_KEY` empty there: giving both a variable and its file is refused.

<<< ../../../../../docker/complete.env{ini}

## Backup service

Both Compose files have a `backup` service, off until you [turn it on](./backup#back-up-every-day). It reads [backup.env](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/backup.env) and runs [backup.sh](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/backup.sh):

<<< ../../../../../docker/backup.env{ini}

::: details backup.sh

<<< ../../../../../docker/backup.sh{sh}

:::

## Choose another image

The Compose files name the image of their own version, `ghcr.io/spendid-app/spendid:0.1.0`. There is no `latest` tag: an instance changes version only when you [update it](./maintenance#update).

`SPENDID_TAG`, in a file named `.env` beside the Compose file, selects another tag. The `-distroless` one is a smaller image, without shell or package manager:

```ini
SPENDID_TAG=0.1.0-distroless
SPENDID_BACKUP_TAG=0.1.0
```

The [backup and restore](./backup) commands that run `sh`, and the backup service with SQLite, need the default image, which `SPENDID_BACKUP_TAG` gives to that service.

# Compose files

The files of an instance, as they are in the `docker/` folder of the repository at version 0.1.0. Take one of the two sets, never both on the same machine: they belong to the same project, `spendid`, and share the `spendid-data` volume.

In both, the server runs as an unprivileged user (`65532`), without any Linux capability: a folder of the machine mounted on `/data` must belong to that user, and even `--user 0` does not give the rights of root in its container.

## With SQLite

One container, the database and the media on the `spendid-data` volume. The [compose.minimal.yaml](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/compose.minimal.yaml) file:

<<< ../../../../../docker/compose.minimal.yaml{yaml}

Its three required variables are in `.env`, beside it ([minimal.env](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/minimal.env) in the repository). Any other [variable](./configuration) can be added to it:

<<< ../../../../../docker/minimal.env{ini}

## With PostgreSQL

The server and PostgreSQL 19, the database on the `pgdata` volume and the media on `spendid-data`. The [compose.yaml](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/compose.yaml) file:

<<< ../../../../../docker/compose.yaml{yaml}

Its variables are in `.env`, beside it ([complete.env](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/complete.env) in the repository), where an empty one counts as unset. `DATABASE_URL` is not among them: `compose.yaml` builds it from `POSTGRES_PASSWORD`.

<<< ../../../../../docker/complete.env{ini}

## Backup service

Neither file has a backup service: [back up every day](./backup#back-up-every-day) gives the block to add to it, and the script that it runs.

## Choose another image

The Compose files name the image of their own version, `ghcr.io/spendid-app/spendid:0.1.0`. There is no `latest` tag: an instance changes version only when you [update it](./maintenance#update).

`SPENDID_TAG`, in `.env`, selects another tag, and wins over the version of `compose.yaml`: change it there too when you [update](./maintenance#update). The `-distroless` one is a smaller image, without shell or package manager:

```ini
SPENDID_TAG=0.1.0-distroless
SPENDID_BACKUP_TAG=0.1.0
```

`SPENDID_BACKUP_TAG` is for the [backup service](./backup#back-up-every-day), which needs the default image with SQLite.

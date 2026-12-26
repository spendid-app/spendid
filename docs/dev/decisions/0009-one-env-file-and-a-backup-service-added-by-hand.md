# 0009. One `.env` file per instance, and a backup service added by the operator

- Status: accepted
- Date: 2026-12-26
- Issue: #548

## Context

The [plan](../plan/operations.md#deployment) gave the PostgreSQL install its secrets through three files and its other
variables in `complete.env`, SQLite its variables in `minimal.env`, and both Compose files a `backup` service turned on
by a profile, with `backup.env`. Installing took commands that wrote files, permissions to explain and several env
files, and the minimal Compose file showed a service that a first install does not run. Operators create the files with
the tool of their choice, often without a shell.

Rejected: keeping the secret files as the default, which needs shell commands and a password written twice; keeping the
backup service behind a profile, which keeps it in the file of every first install.

## Decision

An instance is two files, `compose.yaml` and a `.env` beside it, which holds its variables and secrets and which Compose
also reads. With PostgreSQL, the operator writes the database password once, as `POSTGRES_PASSWORD`, and `compose.yaml`
builds `DATABASE_URL` from it. `_FILE` variables stay supported and documented. The Compose files hold no backup
service: `docker/backup.sqlite.yaml` and `docker/backup.postgresql.yaml` give the block to paste into them, with its
settings inline.

## Consequences

The secrets are in the environment of the containers and in one file of the host, readable through `docker inspect`.
The database password must be made of letters and digits, since it is written into a URL. Operators add the backups
themselves, and keep their block when they replace their Compose file. A test checks that each block, pasted, gives a
valid file and backs up the database of that file.

# Build the image

An instance normally runs the published image: see [self-hosting](../self-hosting/). Build it yourself to try a change, or to run a version that is not released.

You need Docker, and `git`. The build takes a minute or two.

## Default image

Get the sources:

<!-- not-run-in-ci -->

```sh
git clone https://github.com/spendid-app/spendid.git
cd spendid
```

Build the image from the root of the repository, under the name that the Compose files expect, so that Docker uses it instead of downloading the published one:

```sh
docker build --file docker/Dockerfile --tag ghcr.io/spendid-app/spendid:0.1.0 .
```

The build also compiles the web app, and the image holds it: no other container serves it. The image is made for the architecture of your machine, amd64 or arm64.

Then start it, with the files of the [quick start](../self-hosting/quick-start) or of the [installation with PostgreSQL](../self-hosting/postgresql) in a folder of their own, or from the sources. From the sources, create `docker/.env` with the content of `docker/minimal.env`, set its `SECRET_KEY`, then name the Compose file: in `docker/`, `docker compose` alone takes `compose.yaml`, which starts PostgreSQL.

<!-- not-run-in-ci -->

```sh
docker compose --file docker/compose.minimal.yaml up --detach --wait
```

After another build, the same command recreates the server with the new image.

## Distroless variant

The default image has a shell. A smaller one, without shell or package manager, is the other target of the same file:

```sh
docker build --file docker/Dockerfile --target runtime-distroless --tag ghcr.io/spendid-app/spendid:0.1.0-distroless .
```

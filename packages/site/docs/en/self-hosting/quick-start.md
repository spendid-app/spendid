# Quick start

Five steps to a minimal instance: one container, with its data in SQLite. It suits a trial, a family or a small team, and you can configure everything else later.

You need a Linux machine, amd64 or arm64, with [Docker Engine](https://docs.docker.com/engine/install/) 25 or newer and its Compose plugin. Add `sudo` before `docker` if your user is not in the `docker` group.

## 1. Create the two files

Create a folder named `spendid`, only for this instance, and put two files in it, with the editor or the tool of your choice.

`compose.yaml` says what Docker starts ([on GitHub](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/compose.minimal.yaml)):

::: code-group

<<< ../../../../../docker/compose.minimal.yaml{yaml} [compose.yaml]

:::

`.env` holds your settings ([on GitHub](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/minimal.env)):

::: code-group

<<< ../../../../../docker/minimal.env{ini} [.env]

:::

Run every command of this page from this folder.

## 2. Set the secret key

In `.env`, give `SECRET_KEY` a long random value of letters and digits. It looks like `SECRET_KEY=k7Qm2xVd…9aLp`, with 64 characters. A password manager can generate it, or the command `openssl rand -hex 32`. The server refuses to start without it, or with fewer than 32 characters.

This key protects the sessions and the payment methods. Keep a copy of it in a password manager.

`.env` now holds a secret: let only your account read it (`chmod 600 .env`).

## 3. Set the address

`BASE_URL`, in `.env`, is the address that you will type in the browser. At any other address, spendid refuses the sign-ups and sign-ins of a browser.

- **On this same machine**, change nothing: it is already `http://localhost:3000`.
- **From another device of your network**, such as a phone, replace `localhost` with the IP address of the machine, and add `SPENDID_BIND_ADDRESS`, which opens the port to the network. Without it, only the machine itself reaches the server:

```ini
BASE_URL=http://192.168.1.10:3000
SPENDID_BIND_ADDRESS=0.0.0.0
```

## 4. Start the server

::: warning
On a machine that the internet reaches, such as a rented server, do not set `SPENDID_BIND_ADDRESS` to `0.0.0.0`: it would open port 3000 to everyone, as a firewall such as `ufw` does not stop a port that Docker publishes. [Network access](./network-access) shows other ways to reach the instance from your devices.
:::

```sh
docker compose up --detach --wait
```

The first start downloads the image. The command ends once the server is ready.

## 5. Create your account

Open your address in a browser, `http://localhost:3000` by default, and choose **No account yet? Sign up**. Your instance works: the [guide](../guide/) explains how to create a first group.

::: details The port is taken, the page does not open, or the sign-up is refused {.help}

- If step 4 says that port 3000 is already allocated or in use, change the first `3000` of `ports` in `compose.yaml`, such as `"${SPENDID_BIND_ADDRESS:-127.0.0.1}:3001:3000"`, give `BASE_URL` the same port, and use it in the commands of these pages. Then run step 4 again.
- Check that the server answers, on its own machine:

  ```sh
  curl --fail http://localhost:3000/health
  ```

- If the page opens on the machine of the server but not on another device, check `SPENDID_BIND_ADDRESS` in `.env` (step 3), then run the command of step 4 again.
- If the page says that it is not at the address of the server, correct `BASE_URL`, then run the command of step 4 again.
- Read the logs with `docker compose logs spendid`.

:::

## Stop the server

```sh
docker compose down
```

Your data stays on the volume of the instance, and step 4 starts it again.

::: danger
`docker compose down --volumes` deletes the volumes, and with them every account, group, photo and backup.
:::

## Then

Before you give the address to others:

1. **[Use HTTPS](./network-access).** Over plain HTTP, passwords travel in clear.
2. **[Choose who can sign up](./configuration#registration).** By default, anyone who reaches the server can.
3. **[Add the backups](./backup#back-up-every-day)**, and test a restore.
4. **[Set up the e-mails](./configuration#e-mail)**, if you want verified addresses and password resets.

A setting goes in `.env`, on a line of its own. The command of step 4 then applies it.

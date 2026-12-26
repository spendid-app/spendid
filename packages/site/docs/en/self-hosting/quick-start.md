# Quick start

Five steps to a minimal instance: one container, with its data in SQLite. It suits a trial, a family or a small team, and you can configure everything else later.

You need a Linux machine, amd64 or arm64, with [Docker Engine](https://docs.docker.com/engine/install/) 25 or newer and its Compose plugin. Add `sudo` before `docker` if your user is not in the `docker` group.

## 1. Download the files

Create a folder for the instance, with its two files:

```sh
mkdir spendid
cd spendid
curl --fail --silent --show-error --location --output compose.yaml \
  https://raw.githubusercontent.com/spendid-app/spendid/v0.1.0/docker/compose.minimal.yaml
curl --fail --silent --show-error --location --output minimal.env \
  https://raw.githubusercontent.com/spendid-app/spendid/v0.1.0/docker/minimal.env
```

Run every other command from this folder.

::: details What the two files contain

`compose.yaml` says what Docker starts:

<<< ../../../../../docker/compose.minimal.yaml{yaml}

`minimal.env` holds your settings:

<<< ../../../../../docker/minimal.env{ini}

:::

## 2. Generate the secret key

```sh
sed -i "s|^SECRET_KEY=.*|SECRET_KEY=$(openssl rand -base64 48)|" minimal.env
```

This key protects the sessions and the payment methods. Keep a copy of it in a password manager.

## 3. Set the address

`BASE_URL`, in `minimal.env`, is the address that you will type in the browser. At any other address, spendid refuses sign-ups and sign-ins.

- **On this same machine**, change nothing: it is already `http://localhost:3000`.
- **From another device of your network**, replace `localhost` with the IP address of the machine:

```ini
BASE_URL=http://192.168.1.10:3000
```

## 4. Start the server

```sh
docker compose up --detach --wait
```

The first start downloads the image. The command ends once the server is ready.

## 5. Create your account

Open your address in a browser, `http://localhost:3000` by default, and choose **No account yet? Sign up**. Your instance works: the [guide](../guide/) explains how to create a first group.

::: details The page does not open, or refuses the sign-up

- Check that the server answers, on its own machine:

  ```sh
  curl --fail http://localhost:3000/health
  ```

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
3. **[Turn on the backups](./backup#back-up-every-day)**, and test a restore.
4. **[Set up the e-mails](./configuration#e-mail)**, if you want verified addresses and password resets.

A setting goes in `minimal.env`, on a line of its own. The command of step 4 then applies it.

# Network access

::: warning spendid is in beta
Do not expose your instance to the internet without protection. Keep it on a private network, your own or a [tailnet](#https-with-tailscale), or behind [Cloudflare Access](#https-with-a-cloudflare-tunnel).
:::

By default, the Compose files publish the port on `127.0.0.1`: only the machine of the server reaches the instance, at `http://localhost:3000`. There are several ways to use it from other devices:

| Way                                                                         | Who reaches the instance        | HTTPS | What it takes                       |
| --------------------------------------------------------------------------- | ------------------------------- | ----- | ----------------------------------- |
| [Plain HTTP](#plain-http-on-a-private-network)                              | the devices of the same network | no    | a setting that opens the port       |
| [Tailscale](#https-with-tailscale)                                          | the devices of your tailnet     | yes   | a Tailscale account, on each device |
| [Cloudflare tunnel](#https-with-a-cloudflare-tunnel) with Access            | the people you allow            | yes   | a Cloudflare account and a domain   |
| [Reverse proxy](./reverse-proxy) <Badge type="danger" text="Discouraged" /> | anyone who reaches the proxy    | yes   | a domain and an open port           |

## Set BASE_URL to the address you open

`BASE_URL` is the address that people type in their browser: the same scheme, the same name or IP address, and the same port. When a page is opened at another address, the server refuses its sign-ups, its sign-ins and its changes, and the page says that it is not at the address of the server.

The scheme of `BASE_URL` also decides on the session cookie: `Secure` with `https://`, which browsers then keep over HTTPS only, and not with `http://`. When it changes, everyone signs in again.

What a browser has not sent yet stays at the address where it was typed: before you change `BASE_URL`, open spendid online on each device.

After a change in `.env`, recreate the container:

```sh
docker compose up --detach --wait
```

## Plain HTTP on a private network

In `.env`, give `BASE_URL` the address of the machine on the network, with the port, and open the port with `SPENDID_BIND_ADDRESS`:

```ini
BASE_URL=http://192.168.1.10:3000
SPENDID_BIND_ADDRESS=0.0.0.0
```

`SPENDID_BIND_ADDRESS` is the address of the machine on which Docker publishes the port, and `0.0.0.0` means all of them. Without it, a phone on the same Wi-Fi cannot open the instance, even with the right `BASE_URL`.

Give that machine a fixed address in your router, as the address would otherwise change one day. [Recreate the container](#set-base-url-to-the-address-you-open), then open `http://192.168.1.10:3000` on another device of the network.

On a machine that the internet also reaches, `0.0.0.0` would open the port to everyone: give `SPENDID_BIND_ADDRESS` the private address of the machine instead, such as its address in your VPN. The server then no longer answers at `localhost`: use that address in the commands of these pages.

This has limits:

- **The traffic is in clear.** Anyone on the network can read the passwords, the session cookie and the expenses. Keep it for a network whose devices you trust, or for a VPN that encrypts the traffic, such as WireGuard. Never open the port on the internet.
- **Browsers keep some buttons for HTTPS.** The QR code of an invitation cannot be copied or shared; its link can be copied.

## HTTPS with Tailscale

[Tailscale](https://tailscale.com) connects your devices in a private network, the tailnet, and gives the machine of the server a name and a certificate. Nothing is open on the internet.

1. Install Tailscale on the machine of the server and on each device that uses spendid.
2. In the [DNS page](https://login.tailscale.com/admin/dns) of the admin console, enable MagicDNS, then HTTPS certificates. The names of the machines that get a certificate are published in public logs: choose one that says nothing private.
3. On the machine of the server, share port 3000 over HTTPS:

```sh
tailscale serve --bg 3000
tailscale serve status
```

4. The second command shows the address, such as `https://server.tailnet-name.ts.net`. Set it in `.env`, and trust the address of the client that Tailscale forwards:

```ini
BASE_URL=https://server.tailnet-name.ts.net
TRUST_PROXY=true
```

5. If `.env` sets `SPENDID_BIND_ADDRESS`, remove it: Tailscale reaches the port on the machine itself, and nobody goes around it. Then recreate the container.

The sharing resumes after a restart of the machine. `tailscale serve reset` ends it.

## HTTPS with a Cloudflare tunnel

A [Cloudflare tunnel](https://developers.cloudflare.com/tunnel/) publishes the instance under your domain without opening a port: `cloudflared`, on your machine, calls Cloudflare, which forwards the requests. Cloudflare decrypts the traffic on the way, and can therefore read it.

While spendid is in beta, put [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/), of Cloudflare Zero Trust, in front of it: Access asks for a sign-in before a request reaches your server, and only lets through the people you name.

1. Add your domain to Cloudflare.
2. In the dashboard, under **Networking** > **Tunnels**, create a tunnel, and run on the machine of the server the installation command that it shows.
3. So that the people you name can sign in with a code sent to their e-mail address, add **One-time PIN** under **Zero Trust** > **Integrations** > **Identity providers**.
4. Protect the address before you publish it. Under **Zero Trust** > **Access controls** > **Applications**, select **Create new application**, then **Self-hosted and private**, and **Add public hostname** with the subdomain and the domain of the instance. Give it a policy whose action is **Allow**, with an **Include** rule of the selector **Emails** that lists the address of each person.
5. In the tunnel, add a route of the type **Published application**: the same subdomain and domain, and `http://localhost:3000` as the service URL.
6. Set the address in `.env`, and trust the address of the client that Cloudflare forwards:

```ini
BASE_URL=https://spendid.example.com
TRUST_PROXY=true
```

7. If `.env` sets `SPENDID_BIND_ADDRESS`, remove it: `cloudflared` reaches the port on the machine itself. Then recreate the container.

Open the address in a private window: the sign-in page of Cloudflare must show before spendid.

With Access:

- Add the e-mail address of a new member to the policy before you send them an invitation link.
- An Access session lasts 24 hours by default, and you can make it longer. When it ends, reload the page to sign in again.
- The sign-in of Access is made for a browser: a script that calls the API, and the Android app in development, need more setup to pass it.

Before you share the address:

- Set [`REGISTRATION`](./configuration#registration) to `invite` or `closed`, as a second barrier.
- Block `/ready` with a security rule of Cloudflare: it is [not meant for the public](./reverse-proxy#private-routes).
- Leave off the options of Cloudflare that add scripts to the pages, such as Rocket Loader: the [security policy](./reverse-proxy#security-headers) of spendid blocks them.
- Create a named tunnel, as above. A quick tunnel (`trycloudflare.com`) does not carry the [real-time stream](./reverse-proxy#what-the-real-time-stream-needs).
- Cloudflare refuses a request over 100 MB on its Free and Pro plans, which only the import of a very large group reaches.

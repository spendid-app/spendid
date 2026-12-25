# Network access

After the [installation](./installation), the instance only works in a browser of its own machine, at `http://localhost:3000`. There are several ways to use it from other devices:

| Way                                                  | Who reaches the instance        | HTTPS | What it takes                       |
| ---------------------------------------------------- | ------------------------------- | ----- | ----------------------------------- |
| [Plain HTTP](#plain-http-on-a-private-network)       | the devices of the same network | no    | nothing                             |
| [Tailscale](#https-with-tailscale)                   | the devices of your tailnet     | yes   | a Tailscale account, on each device |
| [Cloudflare tunnel](#https-with-a-cloudflare-tunnel) | anyone on the internet          | yes   | a Cloudflare account and a domain   |
| [Reverse proxy](./reverse-proxy) of your own         | anyone who reaches the proxy    | yes   | a domain and an open port           |

## Set BASE_URL to the address you open

`BASE_URL` is the address that people type in their browser: the same scheme, the same name or IP address, and the same port. When a page is opened at another address, the server refuses its sign-ups, its sign-ins and its changes, and the page says that it is not at the address of the server.

The scheme of `BASE_URL` also decides on the session cookie: `Secure` with `https://`, which browsers then keep over HTTPS only, and not with `http://`. When it changes, everyone signs in again.

What a browser has not sent yet stays at the address where it was typed: before you change `BASE_URL`, open spendid online on each device.

After a change in the env file, recreate the container:

```txt
docker compose --file <file> up --detach --wait
```

## Plain HTTP on a private network

Give `BASE_URL` the address of the machine on the network, with the port, for example in `minimal.env`:

```txt
BASE_URL=http://192.168.1.10:3000
```

Give that machine a fixed address in your router, as the address would otherwise change one day. Then open `http://192.168.1.10:3000` on another device of the network.

This has limits:

- **The traffic is in clear.** Anyone on the network can read the passwords, the session cookie and the expenses. Keep it for a network whose devices you trust, or for a VPN that encrypts the traffic, such as WireGuard. Never open the port on the internet.
- **The web app can neither be installed nor opened offline.** Browsers only allow it over HTTPS. A page that is already open keeps your changes when the connection drops, and sends them once it is back.
- **Browsers keep some buttons for HTTPS.** The QR code of an invitation cannot be copied or shared; its link can be copied.

## HTTPS with Tailscale

[Tailscale](https://tailscale.com) connects your devices in a private network, the tailnet, and gives the machine of the server a name and a certificate. Nothing is open on the internet.

1. Install Tailscale on the machine of the server and on each device that uses spendid.
2. In the [DNS page](https://login.tailscale.com/admin/dns) of the admin console, enable MagicDNS, then HTTPS certificates. The names of the machines that get a certificate are published in public logs: choose one that says nothing private.
3. On the machine of the server, share port 3000 over HTTPS:

```txt
tailscale serve --bg 3000
tailscale serve status
```

4. The second command shows the address, such as `https://server.tailnet-name.ts.net`. Set it in the env file, and trust the address of the client that Tailscale forwards:

```txt
BASE_URL=https://server.tailnet-name.ts.net
TRUST_PROXY=true
```

5. In the Compose file, publish the port on the machine only, so that nobody goes around Tailscale: `"127.0.0.1:3000:3000"` instead of `"3000:3000"`. Then recreate the container.

The sharing resumes after a restart of the machine. `tailscale serve reset` ends it.

## HTTPS with a Cloudflare tunnel

A [Cloudflare tunnel](https://developers.cloudflare.com/tunnel/) publishes the instance under your domain without opening a port: `cloudflared`, on your machine, calls Cloudflare, which forwards the requests. Cloudflare decrypts the traffic on the way, and can therefore read it.

1. Add your domain to Cloudflare.
2. In the dashboard, under **Networking** > **Tunnels**, create a tunnel, and run on the machine of the server the installation command that it shows.
3. Add a route of the type **Published application**: a subdomain, your domain, and `http://localhost:3000` as the service URL.
4. Set the address in the env file, and trust the address of the client that Cloudflare forwards:

```txt
BASE_URL=https://spendid.example.com
TRUST_PROXY=true
```

5. In the Compose file, publish the port on the machine only: `"127.0.0.1:3000:3000"` instead of `"3000:3000"`. Then recreate the container.

Before you share the address:

- Anyone can now reach the page: set [`REGISTRATION`](./configuration#registration) to `invite` or `closed`.
- Block `/ready` with a security rule of Cloudflare: it is [not meant for the public](./reverse-proxy#private-routes).
- Leave off the options of Cloudflare that add scripts to the pages, such as Rocket Loader: the [security policy](./reverse-proxy#security-headers) of spendid blocks them.
- Create a named tunnel, as above. A quick tunnel (`trycloudflare.com`) does not carry the [real-time stream](./reverse-proxy#what-the-real-time-stream-needs).
- Cloudflare refuses a request over 100 MB on its Free and Pro plans, which only the import of a very large group reaches.

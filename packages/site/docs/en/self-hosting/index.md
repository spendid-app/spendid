# Self-hosting

Run your own spendid server. An instance is one container that serves the web app and its API over HTTP, on port 3000. It keeps its data in SQLite or PostgreSQL, and the photos on a volume.

**New here? Follow the [quick start](./quick-start)**: five steps to a working instance, with SQLite.

## SQLite or PostgreSQL

|            | [SQLite](./quick-start)               | [PostgreSQL](./postgresql)  |
| ---------- | ------------------------------------- | --------------------------- |
| Meant for  | a family or a small team              | an instance with many users |
| Containers | one                                   | two                         |
| Writes     | one at a time                         | concurrent                  |
| Backup     | one database file, with `VACUUM INTO` | `pg_dump`                   |

The server behaves the same on either. **There is no automatic migration from one to the other**, so choose before you invite others. The <a target="_blank" href="../api/explorer#tag/exports/GET/groups/{groupId}/export.json" v-pre>JSON export</a> of a group, a route of the API, does not replace one: it carries no account, membership, payment method or photo, and importing it into another instance comes in a later version.

Keep a SQLite database on a local disk, since its write-ahead log does not work over a network filesystem, and do not share its file between servers.

::: warning One server per instance
Run exactly one server per instance, with PostgreSQL too: the real-time streams, the rate limits and the change signals live in its memory.
:::

## Once it runs

- **Open it to others**: [network access](./network-access) compares a private network, Tailscale, a Cloudflare tunnel with Access and a [reverse proxy](./reverse-proxy) of your own.
- **Configure it**: [configuration](./configuration) lists every variable, and [Compose files](./compose-files) shows what Docker starts.
- **Keep it running**: [backup and restore](./backup), then [maintenance](./maintenance) for the updates, the logs and the forgotten passwords.
- **Call it**: the [API reference](../api/reference).

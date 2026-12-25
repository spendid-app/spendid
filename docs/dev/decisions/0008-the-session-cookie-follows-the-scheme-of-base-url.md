# 0008. The session cookie follows the scheme of BASE_URL

- Status: accepted
- Date: 2026-12-25
- Issue: #529

## Context

The [plan](../plan/security.md#authentication-and-sessions) made the session cookie `Secure` whatever the scheme of `BASE_URL`. A browser drops such a cookie when it receives it over plain HTTP, except on `localhost`. On an instance opened at `http://192.168.1.10:3000`, the password was therefore accepted, the cookie dropped, and the next request answered 401: nobody could sign in, and the page said that the session had ended. A first self-hosted instance is often reached that way, on a private network or through a VPN that encrypts the traffic itself.

Two other answers were rejected:

- Requiring HTTPS. It takes a domain or a certificate authority of one's own before the first trial, for a network that may never leave the house.
- A setting of its own, such as `INSECURE_COOKIES`. It would repeat what `BASE_URL` already says, and could contradict it.

The browsers also keep some features for secure origins. Over plain HTTP, the Web Locks API, the asynchronous clipboard, the share sheet, the installation of the web client and its offline opening do not exist.

A page opened at another address than `BASE_URL` failed before the cookie mattered: the server refused its writes with `forbidden`, the code of a registration it does not let in, and the page blamed the invitation code.

## Decision

The cookie is `Secure`, with the `__Secure-` prefix, when `BASE_URL` is an `https://` URL, and neither when it is an `http://` one. `HttpOnly` and `SameSite=Lax` never change. The scheme of `BASE_URL` decides, not that of the request, which the server does not know behind a proxy.

A write from an origin that is neither that of `BASE_URL` nor one of `WEB_URLS` is refused with a code of its own, `origin_not_allowed` (403), so that a client can tell the user to open the right address. The answer does not name that address.

The web client works without the features above. Without the Web Locks API, two tabs may synchronize the same group at once: the server applies once a mutation that both send, and the local copy ignores an answer older than what it already holds. Only a reload after a reset of the log always replaces the copy, as its numbers do not compare with the previous ones: it may bring an older state back until the next synchronization. What needs a missing feature is not offered, and the link of an invitation is copied with the older command of the browsers. When the browser did not keep the cookie of a session that just opened, the page says why and what to do.

## Consequences

- Over plain HTTP, anyone on the path reads the passwords, the session cookie and the data of the groups. The documentation reserves it for a private network that is trusted, or a VPN, and recommends HTTPS everywhere else.
- An instance whose `BASE_URL` is `https://` keeps the cookie it had.
- An instance that moves from one scheme to the other changes the name of its cookie: everyone signs in again.
- With `BASE_URL` in `https://` and an `http://` origin in `WEB_URLS`, a page of the latter still cannot keep a session, `localhost` aside: the page explains it.
- A client that looked for `forbidden` to recognize a foreign origin looks for `origin_not_allowed`.

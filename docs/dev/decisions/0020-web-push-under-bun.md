# 0020. web-push sends Web Push under Bun

- Status: accepted
- Date: 2026-11-25
- Issue: #25

## Context

The plan sends Web Push to the PWA with `web-push` (VAPID), with keys generated on first start and stored in the database ([stack](../plan/stack.md), [operations](../plan/operations.md)). `web-push` is written for Node.js: this spike checks that it works under Bun before the push jobs rely on it, and describes a hand-written sender as the fallback.

Web Push in short: the browser subscribes at the push service of its vendor (FCM for Chromium) and gives the server an endpoint and two keys. The server signs each request with its VAPID key pair (RFC 8292), so that the push service only accepts messages from the server that the browser subscribed to, and encrypts the payload for the browser (RFC 8291, `aes128gcm`), so that the push service cannot read it.

The spike code is `packages/server/src/push/webpush.ts` and the tests of `packages/server/tests/push/` (Bun 1.4.5, `web-push` 4.0.0, Playwright 1.65.1 with Chromium, Windows 11 and Ubuntu in CI).

### Findings

1. **web-push works under Bun.** Version 4.0.0 is an ES module with named exports only (`import * as` or named imports; there is no default export). `generateVAPIDKeys`, `generateRequestDetails` and `sendNotification` run unchanged: the request goes through `node:https`, which Bun implements, and the encryption through `node:crypto`.
2. **Evidence of a received notification.** A headless Chromium driven by Playwright subscribed with a VAPID key generated at run time; Bun sent the message with `sendNotification`; FCM answered 201 and the service worker of the page received the text and showed the notification:

   ```text
   sub {"endpoint":"https://jmt17.google.com/fcm/send/cdxAp4-SsUs:APA91bHe…","expirationTime":null,"keys":{…}}
   status 201
   received hello from bun 1.4.5
   ```

   `tests/push/browser.test.ts` repeats this check, with `Pushed by Bun 1.4.5.` as the payload.

3. **Offline check.** `tests/push/webpush.test.ts` builds the request with `generateRequestDetails` and checks it without a push service: the ES256 VAPID token verifies with the public key in WebCrypto, its `aud` is the origin of the endpoint, its `exp` is within 24 hours; the `aes128gcm` body, decrypted as a browser does, gives back the payload, and another key cannot decrypt it.
4. **What a browser needs to receive push in a test.** Chromium refuses push in incognito contexts, so Playwright's `newContext` fails with `Registration failed - permission denied`: the test uses a persistent profile. The default headless shell has no push service (`push service not available`): the test uses the `chromium` channel, the full browser in its new headless mode. Playwright's Firefox fails to subscribe (`Error retrieving push subscription`), so only Chromium is tested.
5. **Flaky registrations.** Some fresh FCM registrations hang or get 410 (`push subscription has unsubscribed or expired`) at once, locally about one in four, in CI two attempts in a row once; an attempt that succeeds took up to 43 s on a CI runner. A new profile then succeeds: the browser test retries up to 3 times, each attempt with a new profile and 90 s.
6. **Types.** `web-push` 4.0.0 ships no declarations and `@types/web-push` describes the 3.x API: `src/push/web-push.d.ts` declares the three functions used.

### Hand-written fallback

A sender on WebCrypto alone (about 100 lines, no dependency) was written and verified during the spike, and is not committed:

- Keys: `crypto.subtle.generateKey` ECDSA P-256; the public key is exported raw (65 bytes), the private key is the `d` of its JWK, both base64url, the same format as `web-push`, so keys stored by one work with the other.
- VAPID (RFC 8292): JWT `{"typ":"JWT","alg":"ES256"}` with the claims `aud` (origin of the endpoint), `exp` (now plus 12 hours, at most 24) and `sub` (contact of the server), signed with ECDSA SHA-256; WebCrypto returns the signature as `r‖s`, the JWS format, with no DER conversion. Header `Authorization: vapid t=<jwt>, k=<public key>`.
- Encryption (RFC 8291): an ephemeral ECDH P-256 key pair and a random 16-byte salt per message; ECDH secret with the `p256dh` key of the browser; `IKM = HKDF(salt = auth, ECDH secret, "WebPush: info\0" ‖ browser key ‖ sender key, 32)`; then `CEK = HKDF(salt, IKM, "Content-Encoding: aes128gcm\0", 16)` and `nonce = HKDF(salt, IKM, "Content-Encoding: nonce\0", 12)`; AES-128-GCM over `payload ‖ 0x02`. Body: `salt ‖ record size (4096, 4 bytes) ‖ 65 ‖ sender key ‖ ciphertext`, with the headers `Content-Encoding: aes128gcm`, `Content-Type: application/octet-stream` and `TTL`, sent with `fetch`.
- Verified: with the key pair and salt of RFC 8291 appendix A, it gives the exact message of the RFC; the token verifies with the public key; sent to the same Chromium setup, FCM answered 201 and the service worker received `hello from the hand-written sender on bun 1.4.5`.

## Decision

- The server sends Web Push with `web-push`, through `src/push/webpush.ts` (`generateVapidKeys`, `buildWebPushRequest`, `sendWebPush`); the push provider and the jobs build on it.
- The hand-written fallback is not needed today: it stays described above and replaces `web-push` behind the same three functions if a Bun or `web-push` release breaks it, or if the package is abandoned.
- VAPID keys are never committed: the tests generate them at run time, and the server will generate them on first start and store them in the database, as planned.
- `tests/push/browser.test.ts` runs only when `PUSH_BROWSER_TEST` is true (read by `readTestVars`), since it needs a Chromium download and Google's push service. The `Web Push reaches Chromium` job of `web-push.yml` sets it and installs Chromium without the headless shell; it runs on `main` when the push code changes and every week, not on pull requests; `bun run test` skips it.

### Dependencies

| Package      | Version | Kind                            | License    |
| ------------ | ------- | ------------------------------- | ---------- |
| `web-push`   | 4.0.0   | dependency of `@spendid/server` | MPL-2.0    |
| `playwright` | 1.65.1  | dev dependency                  | Apache-2.0 |

License check of the packages they bring: `asn1.js`, `bn.js`, `http_ece`, `https-proxy-agent`, `agent-base`, `proxy-agent-negotiate`, `debug`, `ms`, `jws`, `jwa` and `safe-buffer` (MIT), `buffer-equal-constant-time` (BSD-3-Clause), `ecdsa-sig-formatter` and `playwright-core` (Apache-2.0); `inherits`, `minimalistic-assert` (ISC) and `safer-buffer` (MIT) were already in the lockfile. MPL-2.0 is a file-level copyleft that allows combination with the GNU licenses (its section 3.3), and `web-push` is not marked "Incompatible With Secondary Licenses"; the others are permissive. All are compatible with AGPL-3.0. Playwright and its Chromium are used by the tests only and are not shipped.

## Consequences

- Push sending has no code of its own to maintain; the declaration file follows the functions used and is checked against the package by the tests, not by the compiler.
- `web-push` 4.0.0 is recent (November 2026) and brings 14 packages, among them a proxy agent the server does not use; if it causes trouble, the fallback removes all of them.
- The browser test depends on Google's push service and on the network: a failure of that CI job after 3 attempts may come from FCM, and the offline test still covers the request.
- Firefox and Safari are not tested; their push services follow the same RFCs as the fallback and `web-push`.

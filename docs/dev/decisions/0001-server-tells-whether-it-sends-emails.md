# 0001. The server tells whether it sends e-mails

- Status: accepted
- Date: 2026-12-15
- Issue: #231

## Context

The [functional specification](../plan/functional.md#screens) offers "forgot password" on the sign-in screen only when the instance has an SMTP server, and with one a new account confirms its address before it can sign in. A client learns the settings of an instance before it signs in from `GET /v1/server`, which the [routes of the plan](../plan/data-api.md#routes) list without that setting. Trying a reset request to find out was rejected: it would send an e-mail, or count against the rate limit, only to learn a setting.

## Decision

`GET /v1/server` answers `sendsEmails`, true when `SMTP_URL` and `SMTP_FROM` are set. The web client offers the forgotten password flow only then, and after a sign-up tells the user to confirm their address instead of signing them in.

## Consequences

- The field is public, like the registration mode: it tells an anonymous visitor whether the instance has an SMTP server, nothing about it.
- A later way of sending e-mails keeps the same field.

# 0001. The server tells whether it sends e-mails

- Status: accepted
- Date: 2026-12-15
- Issue: #231

## Context

The [functional specification](../plan/functional.md#screens) has a forgotten password reset by e-mail only when the instance has an SMTP server, and with one a new account confirms its address before it can sign in. A client learns the settings of an instance before it signs in from `GET /v1/server`, which the [routes of the plan](../plan/data-api.md#routes) list without that setting. Trying a reset request to find out was rejected: it would send an e-mail, or count against the rate limit, only to learn a setting.

## Decision

`GET /v1/server` answers `sendsEmails`, true when `SMTP_URL` and `SMTP_FROM` are set. The web client always shows "Forgot password?", so that the user knows the feature exists, but asks for a reset link only then: without e-mails, its page tells the user to ask the administrator. After a sign-up, a server that sends e-mails makes the client tell the user to confirm their address instead of signing them in.

## Consequences

- The field is public, like the registration mode: it tells an anonymous visitor whether the instance has an SMTP server, nothing about it.
- A later way of sending e-mails keeps the same field.

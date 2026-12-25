# 0007. A request names the account it is meant for

- Status: accepted
- Date: 2026-12-25
- Issue: #527

## Context

The tabs of a browser share one session cookie, so the session may change account under a page left open. The [plan](../plan/synchronization.md#edge-cases-and-guarantees) had the client confirm the account of its session before it sends anything. That check costs one more request, each action has to remember it, and another account can still sign in between the check and the request when the browser has no Web Locks API. An action sent without it, such as the deletion of a group, was carried out for the account of the session, with its rights.

Two other ways for a request to say who it is meant for were rejected:

- A header that every write sent with a cookie must carry. It protects against a mistake of our own client only, as the `Origin` check already stops the other sites, and every script, Bruno request and test that uses a cookie would have to know the identifier of its account.
- A field of the body or a parameter of the path. Each route would declare it, and several `DELETE` routes have no body.

## Decision

A request may carry `x-spendid-account`, the identifier of the account it is meant for. When it is not the account of the session, the server answers 412 `account_mismatch` and carries nothing out. The check belongs to the session check, so that it covers every route of `/v1` that needs a session, new ones included, and comes before the membership: a 404 would tell the client that the group is gone. The routes of better-auth that change the account of the session (password change, end of one session or of the others) check it too. Signing in, signing up and signing out do not: they are about the session of the browser, whoever it belongs to.

A request without the header passes, as before.

The web client names the account that its page shows in every request to `/v1`, reads included, and in the password change. Only `GET /v1/users/me` goes without it, since it tells which account the session belongs to. An action of several requests names in each the account of the moment the user acted. A page that gets `account_mismatch` opens the overview of the account of the session.

The client no longer reads the account before each synchronization, departure from a group or deletion of the account. A synchronization still does when the local copy of the group is not known to be that of the account of the page: there is none, as when a group opens for the first time, or it is that of another account.

The Android app has a bearer token, which belongs to one account, so nothing changes under its screens. It names the owner of its outbox in the header all the same, which spares it the read of the account before it sends, and handles `account_mismatch` as the web client does.

## Consequences

- The check and the action are one request: nothing can come between them, with or without the Web Locks API. The lock of the session stays for the synchronization, whose answers are written in the local copy that the tabs share.
- A client that does not send the header is not protected. Requiring it later only takes one more refusal.
- A page that has not read its account yet names none: its requests are carried out for the account of the session.
- What a browser requests by itself, such as the address of a photo, carries no header. These are reads.
- A web client on another origin (`WEB_URLS`) sends a CORS preflight before its reads too.

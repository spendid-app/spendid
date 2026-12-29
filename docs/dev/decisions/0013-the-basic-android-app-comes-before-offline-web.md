# 0013. The basic Android app comes before offline web

- Status: accepted
- Date: 2026-12-29
- Issue: #672

## Context

The [roadmap](../plan/roadmap.md) finished the web client, offline then complete, before any mobile work. The maintainer
finds a basic Android app more useful than offline web: the web client already runs a group, and keeps the changes made
without a network in an open group.

Rejected:

- Moving only the mobile core ahead: it has no screen, so no app would come before the complete mobile phase.
- An app with the main screens only: the first version should not take anything away from someone who uses the web
  client.
- An app that needs the network: the local copy and the outbox are the design of the app, and adding them later would
  mean writing it again.

## Decision

Phase 3 is a basic Android app: the mobile core, an app with the features that the web client has when it is
released, offline included and in the same languages, and a signed APK published with each release. What belongs to a
keyboard or to a large window is not one of them. Offline web becomes phase 4 and complete web phase 5. Phase 6 brings
the app what the web client gained in between, with what only a phone adds, and phase 7 the distribution through F-Droid
or IzzyOnDroid.

## Consequences

An app can be installed much earlier. Offline use and live updates of the web client wait for it.

The application identifier and the signing key are chosen before the first published APK, and the identifier cannot
change afterwards.

The phase is larger than an app with the main screens only. From phase 4, the web client gets ahead of the app again
until phase 6, and every change of the protocol has to keep both clients working.

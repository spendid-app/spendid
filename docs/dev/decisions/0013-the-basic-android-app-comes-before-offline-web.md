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
- An app that needs the network: the local copy and the outbox are the design of the app, and adding them later would
  mean writing it again.

## Decision

Phase 3 is a basic Android app: the mobile core, the screens to run a group from the first expense to the last
reimbursement, offline included, and a signed APK published with each release. Offline web becomes phase 4 and complete
web phase 5. Phase 6 keeps the screens and features the basic app leaves out, and phase 7 the distribution through
F-Droid or IzzyOnDroid.

## Consequences

An app can be installed much earlier. Offline use and live updates of the web client wait for it.

The application identifier and the signing key are chosen before the first published APK, and the identifier cannot
change afterwards.

Until phase 6, the app does less than the web client, and every change of the protocol has to keep both clients working.

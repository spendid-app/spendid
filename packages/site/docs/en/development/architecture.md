# Architecture

The diagrams of this page come from the design plan of the repository (`docs/dev/plan/`), which remains the reference: they are included from it at build time.

## Overview

The server is the source of truth: clients send intents, the server validates them and records every write in a log numbered per group. Dashed arrows are optional or asynchronous.

<!--@include: ../../../../../docs/dev/plan/stack.md#architecture-overview-->

## Packages

Dependencies between the packages of the monorepo. Dashed arrows are produced or shared files, not imports.

<!--@include: ../../../../../docs/dev/plan/monorepo.md#package-dependencies-->

## Data model

<!--@include: ../../../../../docs/dev/plan/data-api.md#data-model-->

## Offline synchronization

A client writes into a local outbox, then sends its mutations in batches. States of a mutation in the outbox:

<!--@include: ../../../../../docs/dev/plan/synchronization.md#outbox-states-->

Synchronization cycle between a client, the server and the other devices of the group:

<!--@include: ../../../../../docs/dev/plan/synchronization.md#synchronization-cycle-->

The web client keeps a copy of each group it opens in the browser (IndexedDB, through Dexie). The group screens read that copy only, with the outbox replayed on top, so a change shows at once. A group is synchronized when it opens, when the window gets the focus back and after each change; a change the server refuses, or that conflicts with another member's, is reported, in a toast when the page does not show the notices of its group, and the server's version is shown. Whatever page shows, the changes that wait in any group are sent when the application opens, when the network comes back and when the window shows again. Signing out removes the copy, and asks first when changes would be lost with it.

## Notifications

Web Push and UnifiedPush carry a summary encrypted for the device, already written in its user's language, so the notification shows at once. FCM only carries the group and the log number: the device synchronizes, then builds the notification.

<!--@include: ../../../../../docs/dev/plan/hard-problems.md#notifications-->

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

## Notifications

A push only carries the group and the log number: the device synchronizes, then builds the notification in its user's language.

<!--@include: ../../../../../docs/dev/plan/hard-problems.md#notifications-->

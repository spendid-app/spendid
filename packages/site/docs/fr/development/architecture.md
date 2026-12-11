# Architecture

Les diagrammes de cette page viennent du plan de conception du dépôt (`docs/dev/plan/`), qui reste la référence : ils en sont inclus à la construction du site, et leurs libellés restent donc en anglais.

## Vue d'ensemble

Le serveur fait foi : les clients envoient des intentions, le serveur les valide et inscrit chaque écriture dans un journal numéroté par groupe. Les flèches en pointillé sont optionnelles ou asynchrones.

<!--@include: ../../../../../docs/dev/plan/stack.md#architecture-overview-->

## Paquets

Dépendances entre les paquets du monorepo. Les flèches en pointillé sont des fichiers produits ou partagés, pas des imports.

<!--@include: ../../../../../docs/dev/plan/monorepo.md#package-dependencies-->

## Modèle de données

<!--@include: ../../../../../docs/dev/plan/data-api.md#data-model-->

## Synchronisation hors ligne

Un client écrit dans une file d'envoi locale (outbox), puis envoie ses mutations par lots. États d'une mutation dans la file :

<!--@include: ../../../../../docs/dev/plan/synchronization.md#outbox-states-->

Cycle de synchronisation entre un client, le serveur et les autres appareils du groupe :

<!--@include: ../../../../../docs/dev/plan/synchronization.md#synchronization-cycle-->

## Notifications

Web Push et UnifiedPush transportent un résumé chiffré pour l'appareil, déjà rédigé dans la langue de son utilisateur : la notification s'affiche aussitôt. FCM ne transporte que le groupe et le numéro de journal : l'appareil se synchronise, puis construit la notification.

<!--@include: ../../../../../docs/dev/plan/hard-problems.md#notifications-->

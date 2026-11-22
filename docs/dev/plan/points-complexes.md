# Points complexes et pistes de résolution

Tailles relatives, sans durée : S, M, L, XL. Le risque dit à quel point on peut se tromper en l'écrivant.

| Point                                    | Taille | Risque | Piste en bref                                                                                         |
| ---------------------------------------- | ------ | ------ | ----------------------------------------------------------------------------------------------------- |
| Synchronisation hors-ligne               | XL     | haut   | journal par groupe, file d'envoi, `rev` par entité, mêmes règles en Dart et en TypeScript             |
| Soldes et plan de remboursement          | L      | moyen  | entiers, arrondi déterministe, deux implémentations, fixtures communes                                |
| Client Dart généré                       | M      | haut   | spike en phase 0 sur l'OpenAPI réel (dont l'union des mutations), repli sur un client écrit à la main |
| Notifications multi-fournisseurs         | L      | moyen  | le push ne porte que « groupe X changé », le texte est construit sur l'appareil                       |
| Participants sans compte et rattachement | M      | moyen  | un participant ne se rattache qu'à un compte, premier arrivé premier servi                            |
| Pièces jointes hors-ligne                | M      | faible | file d'envoi séparée, contenu adressé par sha256, compression côté appareil                           |
| Temps réel SSE derrière un proxy         | S      | moyen  | un flux par utilisateur, battement de cœur, guide proxy                                               |
| Authentification web et mobile           | M      | faible | cookie pour le web, bearer pour Flutter, `Origin` listé pour le mobile                                |
| Suppression et rétention                 | S      | moyen  | marqueurs de suppression, purge après délai, resynchro complète au-delà                               |
| Saisie des montants                      | S      | faible | exposant par devise, séparateurs selon la langue                                                      |
| Publication Android                      | M      | moyen  | variantes `google` et `foss`, signature, F-Droid                                                      |

## Synchronisation hors-ligne

Le protocole est dans [synchronisation.md](synchronisation.md).

- **Numéros du journal sans trous.** Un compteur global peut publier le numéro 12 avant le 11 (deux transactions qui se terminent dans le désordre), et un client qui a lu 12 rate 11 pour toujours. Piste : un compteur `groups.change_seq` incrémenté sous verrou de ligne dans la même transaction que l'écriture ; les écritures d'un groupe se sérialisent.
- **Deux clients, un protocole.** TypeScript (Dexie) et Dart (Drift) implémentent la même machine à états, accordée par des scénarios JSON dans `fixtures/` (deux appareils, déconnexion, rejeu, conflit) et des tests de propriétés : quel que soit l'ordre de livraison, tous les appareils convergent vers le même état.

## Soldes et plan de remboursement

- **Arrondi.** Un total de 10,00 divisé par 3 donne 3,34 + 3,33 + 3,33. Méthode du plus grand reste ; à reste égal, le centime va à l'identifiant le plus petit (ordre des octets de l'UUID), donc le résultat est identique partout. Les pourcentages sont en points de base (somme obligatoire de 10 000) et les parts en poids entiers.
- **Plusieurs payeurs.** Le solde d'un participant vaut ce qu'il a payé moins ce qu'il doit, toutes dépenses du groupe confondues ; la somme des soldes est toujours zéro.
- **Plan de remboursement.** Le minimum exact de virements est un problème difficile. On prend la méthode gloutonne : le plus gros débiteur paie le plus gros créancier, égalités par identifiant. Elle donne au plus n−1 virements, et le même plan en TypeScript et en Dart. Elle n'est pas optimale : pour les soldes −6, −5, +2, +4, +5, le minimum est 3 virements et le glouton en fait 4. Ce cas est une fixture de documentation, pas un bug.
- **Entiers.** Le calcul d'une part fait `total × poids` avant la division : avec `number` TypeScript, le produit dépasse 2^53 pour les gros totaux et l'arrondi devient faux. Ce calcul se fait en `BigInt`. Le `int` 64 bits de Dart suffit parce que les poids sont plafonnés (parts de 1 à 1000, pourcentages de 1 à 10 000 points de base) : 10^12 × 10^4 = 10^16, très en dessous de 9,2·10^18. Ces plafonds vivent dans `shared`.
- **Propriétés et fixtures.** Les propriétés testées sont dans [tests.md](tests.md). Fixtures de départ : 12 cas pour les soldes et les virements (liste vide, créancier seul, dépenses croisées, chaîne réduite à un virement, égalités, très grands montants, cas non optimal) et 11 pour la répartition (10,00 divisé par 3, pourcentages en points de base, poids nul, total 2^53−1 réparti entre 3 participants). Les résultats de référence sont à valider quand `core` existera, avant de figer les fichiers.

## Client Dart généré

hey-api ne produit que du TypeScript. Candidats : openapi-generator (dart-dio) ou swagger\_parser. Risques : version de la spécification (3.0 contre 3.1) émise par zod-openapi, énumérations, champs nuls, union des mutations, SSE hors spécification. Spike : générer sur l'OpenAPI réel dès qu'il compte cinq routes. Repli : un client écrit à la main (environ 25 routes) dans `client_dart`, avec les mêmes modèles.

## Notifications multi-fournisseurs

Le payload envoyé par un fournisseur ne contient que l'identifiant du groupe et le numéro du journal. L'appareil se synchronise, puis construit lui-même la notification dans la langue de l'utilisateur. Conséquences : le relais FCM et les distributeurs UnifiedPush ne voient aucun contenu, et le même code sert aux trois fournisseurs. Le relais FCM optionnel ne transporte que cet identifiant, n'enregistre rien et son code est dans le dépôt. Sur Android, les notifications sont rangées par canaux de type (nouvelle dépense, modification, remboursement), réglables dans les paramètres du système.

```mermaid
sequenceDiagram
  participant A as Appareil de l'auteur
  participant S as Serveur
  participant P as Fournisseur push
  participant B as Autre appareil
  A->>S: mutation (nouvelle dépense)
  S->>S: journal, tâche de notification
  S->>P: payload : groupe et seq seulement
  P->>B: push (Web Push, UnifiedPush ou FCM via relais)
  B->>S: GET /changes?since=lastSeq
  S-->>B: changements
  B->>B: notification construite dans la langue de l'utilisateur
```

## Temps réel SSE

Bun coupe une connexion inactive après `idleTimeout` (255 s au plus) : envoyer un commentaire SSE toutes les 25 s. Les navigateurs n'envoient pas d'en-tête personnalisé avec `EventSource` : le web s'authentifie par cookie, Flutter par jeton. Un proxy qui met les réponses en tampon casse le flux : documenter `proxy_buffering off` (nginx) et l'équivalent Caddy et Traefik. Un seul flux par utilisateur (`GET /v1/events`) multiplexe tous ses groupes : le navigateur limite à 6 les connexions HTTP/1.1 par origine, un flux par groupe saturerait cette limite. Le flux n'est qu'un signal, sans rejeu : après une coupure, le client resynchronise tous ses groupes.

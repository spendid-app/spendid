# Analyse des projets existants

Aucun projet open source examiné ne combine écriture hors-ligne, application mobile native et répartitions riches : c'est la place de spendid. « Non indiqué » veut dire que la page officielle ne le dit pas.

## Concurrents

| Produit                                            | Licence                   | Auto-hébergement         | Hors-ligne                                     | Devises                                                  | Répartitions                                         | Compte                          | Pièces jointes                |
| -------------------------------------------------- | ------------------------- | ------------------------ | ---------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------- | ------------------------------- | ----------------------------- |
| [Tricount](https://tricount.com/features)          | non indiquée (lié à bunq) | non                      | oui, synchro au retour du réseau               | conversion vers une devise, source des taux non indiquée | égale par défaut, part modifiable par personne       | non indiqué                     | photos de reçus               |
| [Splitwise](https://www.splitwise.com/)            | propriétaire              | non                      | oui                                            | 100+ ; conversion auto réservée à Pro                    | égale, inégale, %, parts                             | oui                             | scan de reçus (Pro)           |
| [Splid](https://splid.app/english)                 | non indiquée              | non                      | oui (groupe hors-ligne ou synchro)             | 150+, conversion auto                                    | non indiquées                                        | non requis                      | non indiquées                 |
| [Split Pro](https://github.com/oss-apps/split-pro) | MIT                       | oui (Docker, Compose)    | non (PWA)                                      | conversion via fournisseur configuré                     | égale, %, parts, exacte, ajustements, remboursements | oui (e-mail, Google, OIDC)      | disque local ou S3            |
| [Spliit](https://github.com/spliit-app/spliit)     | MIT                       | oui (Docker, Vercel)     | non (PWA)                                      | une devise par défaut                                    | inégales                                             | non, groupe par lien            | S3, optionnel                 |
| [Cospend](https://github.com/julien-nc/cospend-nc) | AGPL-3.0                  | oui, comme app Nextcloud | web non indiqué ; clients Android et iOS tiers | devises créées par projet                                | montants personnalisés                               | compte Nextcloud ou lien public | liens vers fichiers Nextcloud |

## Ce qu'on en tire

- **Split Pro** est le meilleur modèle fonctionnel : types de répartition, activité avec modifications et suppressions, montants en entiers, comptes désactivables, dépenses récurrentes. Son point faible : pas de mode hors-ligne.
- **Spliit** montre le minimum viable (groupe par lien, « qui es-tu ? ») ; spendid garde cette idée pour les participants, mais avec des comptes.
- **Cospend** prouve qu'on peut tenir des participants indépendants des comptes et produire un plan de remboursement, mais dépend de Nextcloud.
- **Tricount** : l'offre est gratuite, sans pub ni plafond de dépenses. Plusieurs payeurs par dépense et formats d'export ne sont pas confirmés par les pages officielles : spendid garde plusieurs payeurs, CSV et JSON dans tous les cas.

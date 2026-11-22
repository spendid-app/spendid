# Gouvernance du dépôt (valable pour tout agent IA)

Objectif : que n'importe quel agent (Claude Code, Codex, Gemini CLI, Cursor, Copilot…) ou un humain puisse prendre le travail sans contexte préalable. La vérité vit dans les fichiers Markdown du dépôt et dans les issues GitHub ; les fichiers propres à un outil ne sont que des pointeurs.

## Instructions et procédures

- `AGENTS.md` à la racine : source unique des consignes pour agents. Contenu : présentation en 10 lignes, commandes (installer, lint, formater, typer, tester, générer), conventions par paquet, règles de revue, interdits, liste des documents à lire. Des `AGENTS.md` courts dans les paquets qui ont des règles propres (`server`, `web`, `mobile`, `core`), sans répéter la racine.
- `CLAUDE.md`, `GEMINI.md`, `.cursor/rules`, `.github/copilot-instructions.md` : un pointeur vers `AGENTS.md`, aucun contenu propre. Un test de CI vérifie qu'ils ne divergent pas.
- Les procédures répétitives (vérifier, ajouter un endpoint, ajouter une chaîne i18n, écrire des tests, publier une version, relire une PR) sont du Markdown simple dans `docs/dev/playbooks/*.md` : étapes numérotées, commandes exactes, critères de fin. Pour Claude Code, `.claude/skills/<nom>/SKILL.md` ne contient qu'un titre, une description et « suis `docs/dev/playbooks/<nom>.md` ».
- Les commandes de vérification sont des scripts du dépôt (`bun run check`, `just check` ou un `Makefile`) : le même script tourne en local, en CI et chez n'importe quel agent.

## Contexte, décisions et tâches

- Le plan (`docs/dev/plan/`) est la référence. Toute déviation passe par un ADR court dans `docs/dev/decisions/NNNN-titre.md` (contexte, décision, conséquences), pour que l'agent suivant ait la raison, pas seulement le résultat. La mémoire propre à un outil n'est jamais la seule trace d'une décision.
- `docs/dev/glossary.md` : vocabulaire fixé (groupe, participant, membre, dépense, remboursement, solde, plan de remboursement, journal, outbox) pour que les agents n'inventent pas de synonymes.
- Les tâches vivent uniquement dans GitHub : une issue par tâche (modèle « tâche » : critères d'acceptation, tests exigés, dépendances par relations d'issues), un jalon par phase, un Projet GitHub avec ses champs (type, priorité, effort S/M/L/XL, statut) et une issue parente par phase ou par grosse tâche pour suivre la progression. Aucun fichier du dépôt ne tient l'état des tâches.
- Un agent lit l'issue avec `gh` ou l'outil GitHub, prend la première issue ouverte dont les dépendances sont fermées, et la ferme par `Closes #N` dans sa PR. Les questions ouvertes sont des issues étiquetées `question`.

## Flux de travail et garde-fous

1. Une branche et une PR par issue, nommées `type/numéro_nom` (type des Conventional Commits, numéro de l'issue, nom en kebab-case repris de son titre, ex. `feat/42_expense-form`). La PR est petite, contient `Closes #42` et suit le modèle de PR : issue liée, ce qui change, comment vérifier, captures pour l'interface, cases de la définition de terminé.
2. Définition de terminé (dans `AGENTS.md`) : `check` vert, tests ajoutés pour tout comportement, client généré à jour, i18n complète (en et fr), documentation touchée si le comportement visible change, ADR si décision, issue liée par `Closes`.
3. CI obligatoire : format, lint, types, knip, tests, vérification des fichiers générés, audit des dépendances. Fusion en squash. Un agent ne fusionne pas sa propre PR : le mainteneur ou un autre agent (liste de contrôle `docs/dev/playbooks/review.md`) valide, ce qui limite l'effet « même modèle, mêmes angles morts ».
4. Commits en Conventional Commits ; la mention de l'agent (co-auteur) est facultative et neutre vis-à-vis de l'outil.

Garde-fous :

- Aucune écriture directe sur la branche principale, aucun `force push` (protection de branche GitHub dès que le dépôt est public).
- Interdits : ajouter une dépendance sans ADR et sans vérifier sa licence (compatible AGPL), ajouter du suivi ou un service tiers, modifier une migration déjà publiée, modifier les fixtures partagées sans mettre à jour `core` et `core_dart` dans la même PR, désactiver ou assouplir un test pour passer au vert, écrire un secret ou une donnée personnelle dans le dépôt.
- Fichiers générés (client, export OpenAPI, modèles Dart) jamais modifiés à la main : on régénère.
- Une tâche trop grande ou ambiguë est découpée ou remontée en commentaire d'issue ou en issue `question`, pas devinée.

## Contribution et licence

- `LICENSE` (AGPL-3.0), `CONTRIBUTING.md` (qui reprend la définition de terminé), `CODE_OF_CONDUCT.md`, `SECURITY.md`, modèles d'issues et de PR, `CODEOWNERS`.
- DCO (`Signed-off-by`) plutôt qu'un CLA, pour garder le projet simple. Un fichier `THIRD_PARTY_LICENSES` généré par la CI liste les dépendances et leurs licences.
- Changelog généré à partir des Conventional Commits, publié avec chaque version.

# Lancer le projet

spendid est un monorepo : des workspaces Bun pour les paquets TypeScript (`packages/*`) et un workspace pub pour les paquets Dart. Toutes les commandes ci-dessous se lancent à la racine du dépôt, sauf mention contraire. Les règles des contributeurs et des agents sont dans `AGENTS.md`, `CONTRIBUTING.md` et les playbooks de `docs/dev/playbooks/` (en anglais) ; cette page sert seulement à démarrer.

## Prérequis

| Outil               | Pour                                                                            |
| ------------------- | ------------------------------------------------------------------------------- |
| Bun 1.4.5           | tout le TypeScript (version dans le `packageManager` de `package.json`)         |
| Docker              | le PostgreSQL de test, l'image du serveur et le test de fumée des reverse proxy |
| Flutter via FVM     | les paquets Dart seulement (version dans `.fvmrc`)                              |
| Linux, macOS ou WSL | les tests de mutation de `core` seulement                                       |

## Installer

```sh
bun install
```

La CI lance `bun install --frozen-lockfile`, qui échoue au lieu de modifier `bun.lock`. Pour les paquets Dart, lancez une fois `fvm flutter pub get` à la racine.

## Vérifier

```sh
bun run format
bun run check
```

`bun run format` réécrit les fichiers avec oxfmt. `bun run check` est la barrière que la CI lance aussi : lint avec types (oxlint, un avertissement échoue), formatage, types de chaque paquet, code mort (knip), fichiers pointeurs des agents, commentaires de doc Dart et numérotation des ADR.

## Tester

Les tests du serveur tournent sur SQLite et sur PostgreSQL. Démarrez d'abord le PostgreSQL de test :

```sh
bun run db:test:up
bun run test:scripts
bun run test
bun run db:test:down
```

- `bun run db:test:up` démarre PostgreSQL 19 sur le port 5433 avec Docker et attend qu'il réponde ; il tourne jusqu'à `bun run db:test:down`, qui efface aussi ses données. Chaque fichier de test y crée sa propre base, donc plusieurs exécutions peuvent le partager.
- Pour utiliser un autre serveur, définissez `TEST_DATABASE_URL` (`postgres://user:password@host:port/<nom>_test`, avec un utilisateur autorisé à créer des bases).
- `bun run test:scripts` teste les scripts et les règles de lint du dépôt ; `bun run test` lance le script `test` de chaque paquet.
- `bun run mutation` lance les tests de mutation de `core` (environ deux minutes, chaque mutant doit être tué). Lancez-le après une modification de `core`, `shared` ou `fixtures`.

## Docker

L'image du serveur se construit depuis `docker/Dockerfile`, avec deux cibles : `runtime` (Bun slim) et `runtime-distroless` (plus petite, sans shell).

```sh
docker build --file docker/Dockerfile --target runtime --tag ghcr.io/spendid-app/spendid:0.1.0 .
```

`docker/compose.minimal.yaml` démarre un seul conteneur, avec ses données dans SQLite, à l'écoute sur le port 3000. Il lit les trois variables obligatoires dans `docker/minimal.env` : renseignez d'abord `SECRET_KEY` (au moins 32 octets, par exemple `openssl rand -base64 48`). `docker/compose.yaml` fait tourner le serveur avec PostgreSQL et `docker/complete.env`, qui liste toutes les variables : voir l'[installation](../self-hosting/installation).

```sh
docker compose --file docker/compose.minimal.yaml up --detach --wait
curl http://localhost:3000/health
```

`bun run smoke:sse-proxy` (environ deux minutes) fait passer le flux temps réel par Caddy, nginx et Traefik, le coupe et vérifie que les clients reprennent, avec les configurations du [guide des reverse proxy](../self-hosting/reverse-proxy).

## Par paquet

| Paquet                     | Commandes                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core`                     | `bun run --filter @spendid/core test`, `bun run mutation`                                                                                                     |
| `shared`, `fixtures`       | `bun run --filter @spendid/shared test`, `bun run --filter @spendid/fixtures test`                                                                            |
| `server`                   | `bun run --filter @spendid/server dev` (port 3000, recharge à chaque modification, lit `packages/server/.env` : copiez `.env.example`), `bun run test:server` |
| `web`                      | `bun run --filter @spendid/web dev`, `bun run --filter @spendid/web build`, `bun run test:web`                                                                |
| `site`                     | `bun run site:dev`, `bun run site:build` (échoue sur un lien mort)                                                                                            |
| `core_dart`, `client_dart` | dans le dossier du paquet : `fvm dart test`, `fvm flutter analyze`, `fvm dart format --set-exit-if-changed .`                                                 |
| `mobile`                   | dans `packages/mobile` : `fvm flutter test`, `fvm flutter analyze`, `fvm dart format --set-exit-if-changed .`                                                 |

Le serveur de développement de `web` (port 5173) transmet `/v1` et `/auth` au serveur sur `http://localhost:3000`, ou à celui que nomme `SPENDID_API_URL` : la page et l'API partagent ainsi une origine, et le cookie de session circule. Le serveur n'accepte les écritures de cette page que si `WEB_URLS` liste `http://localhost:5173`, comme le fait `packages/server/.env.example`.

Chaque paquet qui a ses propres règles a un `AGENTS.md` à côté de son `package.json` ou de son `pubspec.yaml`.

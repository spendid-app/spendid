# 0006. TypeScript 6 for the type check of the web client

- Status: accepted
- Date: 2026-11-23
- Issue: #19

## Context

The repository uses TypeScript 7 (`tsc` written in Go). `.vue` files are type-checked by `vue-tsc`, which loads the JavaScript API of the TypeScript compiler; TypeScript 7 no longer ships that API, and `vue-tsc` 3.3 stops with `ERR_PACKAGE_PATH_NOT_EXPORTED`. Official support goes through the content mappers of TypeScript 7.1 and Vue Language Tools 4, both still in pre-release. Rejected: lowering TypeScript for the whole repository (the server, `shared` and the scripts work with TypeScript 7), type-checking only the `.ts` files of the web client (the components would escape the check), and community checkers such as `vue-tsgo`.

## Decision

`packages/web` declares `typescript` 6.0.3 as its own development dependency. Bun's isolated installation gives `vue-tsc` this version for the web client only; every other package keeps TypeScript 7 from the root.

## Consequences

- `bun run typecheck` checks the `.vue` files today, with the same strict options (`tsconfig.base.json`).
- Two TypeScript versions coexist; the web client may lag behind on language features introduced by TypeScript 7.
- To revisit when stable releases of TypeScript 7.1 and Vue Language Tools 4 check `.vue` files: remove the dependency and use the root `tsc`.

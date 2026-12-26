# 0010. The site describes what exists, not the diagrams of the plan

- Status: accepted
- Date: 2026-12-26
- Issue: #548

## Context

The [plan](../plan/governance.md) had the architecture page of the site include its diagrams at build time. They show
the project as designed, most of it not written yet, so a reader of the site could not tell what spendid does.

Rejected: diagrams of the current state written for the site, a second copy that would drift from the plan and from the
code.

## Decision

The architecture page describes in text what the repository holds, and lists its direct dependencies. It includes
nothing from the plan, which stays the reference for what is to be built.

## Consequences

The page changes with the code, by hand. A test compares its lists of dependencies with the manifests; nothing checks
its text.

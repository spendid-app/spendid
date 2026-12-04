# 0039. The server has no metrics route

- Status: accepted
- Date: 2026-12-04
- Issue: #191

## Context

The plan ([operations](../plan/operations.md#observability)) asked for Prometheus metrics on `/metrics`, disabled by default and protected by a token (`METRICS_TOKEN`). The maintainer decided against metrics and Prometheus. Rejected: shipping the route disabled by default, which would still be code, a secret and proxy rules to maintain.

## Decision

The server serves no metrics: it has no `/metrics` route and no `METRICS_TOKEN` variable. It is observed through its logs, `/health` and `/ready`.

## Consequences

- One secret and one route to keep private less for the person who hosts an instance.
- Request counts, durations, open event streams and the job queue are not available as time series; what happened is read from the logs.

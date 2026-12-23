# 0003. Environments and branch model

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

A single VPS, shared with other projects, hosts staging now and production later. The team is one developer, so process must be light, but production data must be protected and every change must be reversible. Pushing from a laptop to a server, or giving CI broad server access, is not acceptable.

## Decision

Three environments, three long-lived branches, promoted by fast-forward only.

| Environment | Branch | Data | How it is deployed |
|---|---|---|---|
| Dev | any branch, local containers | seeded, disposable | not deployed |
| Staging (homologação) | `staging` | synthetic only | push to `staging` |
| Production | `prod` | real | push to `prod`, after a backup |

- `dev` is the default branch. Every PR merges here and runs CI; nothing deploys from it.
- A manual "promote" workflow fast-forwards `staging` from `dev`, and `prod` from `staging`. It refuses when the target has diverged. Nobody commits to `staging` or `prod` directly; hotfixes go to `dev` and are promoted.
- CI builds images tagged with the commit SHA, pushes them to GHCR, then connects over SSH as a restricted `deploy` user. Its key can only run one forced command (`deploy.sh`), with a single `sudoers` rule and no `docker` group membership. Each environment has its own key (0005).
- Every container has memory and CPU limits and publishes no ports; the shared Caddy routes by host.
- Each environment has its own database, credentials and buckets. Real data never reaches staging.

## Consequences

- Production is always a commit that already ran on staging, and rollback means redeploying a previous SHA.
- A promotion is a deliberate human action, which fits approval once per milestone.
- The workflow that promotes must call the deploy workflow itself, because pushes made with the default `GITHUB_TOKEN` do not trigger other workflows.
- Sharing one VPS is a known risk; a separate production server is re-evaluated before real data is loaded (M10).

# 0005. Production deploy access

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

Staging and production share one VPS and one `deploy` user (0003). Until now one CI key could deploy both environments, and the `prod` GitHub environment had no protection, so a leaked staging credential could reach production. The repository is public, so environment reviewers and deployment branch rules are available on the current GitHub plan. There is one developer.

## Decision

- **One SSH key per environment.** Each key has its own `authorized_keys` line, which forces its environment (`deploy-gate.sh staging` or `deploy-gate.sh prod`). The gate rejects a mismatch, and a line without a valid environment. Each GitHub environment holds only its own `DEPLOY_SSH_KEY`.
- **The `prod` GitHub environment needs an approval** from Mateus, with administrators not allowed to bypass it. "Prevent self-review" stays off: with one developer it would block every deploy.
- **The `prod` environment accepts deployments only from the branches `dev` and `prod`.** `dev` is on the list because `promote` and manual rollbacks run from the default branch, and GitHub checks the branch the workflow *runs from*, not the commit it deploys. Allowing only `prod` would block every promotion. The `guard` job in `deploy.yml` checks that the commit is already on `prod`.

## Consequences

- A leaked staging key, or a workflow edited on a feature branch, cannot deploy production or read its secrets.
- Every production deploy waits for one click. `promote` moves the `prod` branch before that click, so a rejected approval leaves the branch ahead of the running version until the next deploy.
- Both keys log in as the same user, and `sudo` allows `deploy.sh` for either environment. The separation is the forced command, so `authorized_keys`, the gate and `/home/deploy` must stay owned by root.
- If the repository becomes private on the free plan, GitHub drops the environment protection. Review this decision first.

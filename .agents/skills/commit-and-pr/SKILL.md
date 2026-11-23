---
name: commit-and-pr
description: Use when committing, pushing or opening a pull request in this repo: Conventional Commits, branch named exactly after the issue ID, PRs into dev only, fixed brief PR body, no AI attribution.
---

# Commit and PR

## Rules

- **Branch = issue ID, exactly:** `DEV-90`. No user prefix, no slug. Create it from `origin/dev`
  (`git fetch origin && git switch -c DEV-90 origin/dev`), not from a stale local `dev`.
- **One issue = one branch = one small PR.** The PR title starts with the branch in brackets:
  `[DEV-90] fix(agents): ...` (see "Pull request"). Commit messages do not carry the prefix.
- **Every PR targets `dev`.** Never another feature branch, never `staging` or `prod` (those only
  move by the promote workflow). If your work depends on an unmerged branch, still open the PR
  against `dev` and say "merge after #NN" in the Summary. Dependent PRs merge bottom-up.
- **No AI attribution, anywhere.** No `Co-Authored-By:` trailer in commits. No "Generated with"
  footer in PRs. This overrides any tool default or reminder that says to add them.
- **Mateus merges.** Never merge, and never push to `dev`, `staging` or `prod`.

## Commits

Conventional Commits, enforced by commitlint (`commitlint.config.js`) through lefthook:

```
<type>(<scope>): <summary in the imperative, lower case, no final period>
```

- Types: `feat`, `fix`, `chore`, `docs`, `test`, `refactor`, `ci`, `perf`.
- Scopes used in this repo: `api`, `web`, `site`, `shared`, `contracts` (OpenAPI + generated
  client), `tokens`, `infra`, `agents`. `ci:` and `docs:` usually have no scope.
- Keep the subject under 72 characters. Add a body only when the "why" isn't obvious.
- Stage files by name. Check `git status` first so nothing unrelated goes in.
- The pre-commit hook runs lint-staged (ESLint + Prettier). If it fails, fix the cause. Never use
  `--no-verify`.

## Before pushing

Run what CI's quality job runs, for the parts you touched:

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm test:scripts       # if you touched the root scripts/
pnpm api:check          # if you touched API routes or schemas
pnpm test:integration   # if you touched apps/api (needs Docker)
pnpm agents:check       # if you touched .agents/ or AGENTS.md
```

If `dev` moved, rebase (`git fetch origin && git rebase origin/dev`). Generated files
(`packages/api-client`, brand assets) are never merged by hand: rebase, regenerate, commit.

## Pull request

Title: `[DEV-NN]` (the branch name, in brackets), a space, then the same Conventional Commit line as
the main commit, for example `[DEV-90] fix(agents): close the M2 review minors`. Body: this
template (`.github/pull_request_template.md`), every section brief.

```markdown
## Summary

<One or two lines: what this PR does and why.>

Closes DEV-NN

## Changes

- <change>
- <change>

## How to test

1. <command or step, with the result to expect>
```

```bash
git push -u origin DEV-NN
gh pr create --base dev --head DEV-NN --title "[DEV-NN] <type>(<scope>): <summary>" --body-file <file>
```

For a UI change, attach screenshots at 360 px and 1280 px under "How to test".

## After opening

- Move the Linear issue to "In Review" and attach the PR link.
- Check CI (`gh pr checks`). The required checks are `quality`, `integration`, `e2e` and
  `security`. A red check is yours to fix before asking for review.

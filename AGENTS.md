# Escolinha JP — agent rules

Public homepage and internal "Hub Institucional" (PWA) for a social track-and-field foundation in
Rio Verde-GO. Design: `docs/superpowers/specs/2026-11-12-escolinha-jp-system-design.md`; each
milestone has its own spec in `docs/superpowers/specs/` and plan in `docs/superpowers/plans/`.

This file is the single source of agent rules. Detail lives in the skills listed below.

## Language

- Code, comments, docs, commits, skills and agents: **English**.
- Everything an end user sees (panel, site, emails, `aria-label`s): **Brazilian Portuguese**.
- Never Portuguese in identifiers or enum values. Portuguese labels live in the UI.

## Non-negotiables

- **Test first.** Write each test from the acceptance criteria, watch it fail, then implement.
- **Contract-first API.** Routes declare Zod schemas; `packages/api-client` is generated. Never edit
  it by hand: run `pnpm api:spec && pnpm api:client`.
- **The API is the permission authority.** The front end only hides UI.
- **No secrets in the repo.** Secrets live in environment variables and GitHub secrets.
- **One issue = one branch = one small PR into `dev`.** The branch name is exactly the issue ID
  (`DEV-90`). Never open a PR against another feature branch.
- **No AI attribution.** No `Co-Authored-By` trailer, no "Generated with" footer, anywhere.
- **No credential hunting.** Never read credential stores, tokens, browser or IDE state, or other
  agents' transcripts. When a tool or an access is missing, stop and report it.

## Start of every task

Load the `task-intake` skill first. It tells you how to read the Linear issue and which other
skills to load.

## Commands

| Command                                          | What it does                                                                    |
| ------------------------------------------------ | ------------------------------------------------------------------------------- |
| `pnpm install`                                   | Install dependencies (Node 24, pnpm 10)                                         |
| `docker compose -f deploy/compose.dev.yml up -d` | Start the dev Postgres (127.0.0.1:54329)                                        |
| `pnpm dev`                                       | Run api (3000), web (5173) and site (3100)                                      |
| `pnpm lint` / `pnpm typecheck`                   | ESLint and TypeScript, per package                                              |
| `pnpm test`                                      | Unit tests (Vitest)                                                             |
| `pnpm test:scripts`                              | Typecheck, lint and test the root `scripts/`                                    |
| `pnpm test:integration`                          | API integration tests (Testcontainers; needs Docker)                            |
| `pnpm test:e2e`                                  | Playwright smoke tests against the built apps                                   |
| `pnpm api:spec` / `pnpm api:client`              | Export OpenAPI, then regenerate the client                                      |
| `pnpm api:check`                                 | Fail if the committed contract or client is stale                               |
| `pnpm brand:assets`                              | Regenerate icons from the vector logos in `packages/design-tokens/brand/logos/` |
| `pnpm agents:check`                              | Check `.agents/`, tool symlinks, `models.md`, `providers.md` and the indexes    |

## Repo map

| Path                     | Contents                                                                                                                     |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`               | Fastify + Drizzle API, one folder per domain module                                                                          |
| `apps/web`               | Panel: React + Vite PWA                                                                                                      |
| `apps/site`              | Public homepage: Next.js                                                                                                     |
| `packages/shared`        | Zod schemas, permission rules, pure domain rules                                                                             |
| `packages/api-client`    | **Generated** from `openapi.json`. Never edited by hand                                                                      |
| `packages/design-tokens` | Theme tokens (CSS variables) and brand assets                                                                                |
| `e2e`                    | Playwright tests                                                                                                             |
| `deploy`                 | Compose files, Caddy config, deploy and backup scripts                                                                       |
| `docs`                   | Specs, plans, ADRs (`docs/adr`), operations guides                                                                           |
| `.agents`                | Source of skills, subagents, templates, `models.md`, `providers.md`, `orchestrator.md`; `.claude/` only holds symlinks to it |

## Ownership when agents run in parallel

- Never two agents on the same issue or the same files.
- Backend owns `apps/api`, `packages/shared`, the schema, migrations and the API contract.
- Frontend owns `apps/web`, `apps/site`, `packages/design-tokens`, and never touches the schema.
- One schema change at a time, in its own small PR, merged first.
- Generated files are never merged by hand: rebase, regenerate, commit.

## Precedence

The rules, skills and specs of this repo take precedence over global or plugin skills of the tool.
For code in this repo do not use `modern-web-guidance`, `chrome-extensions` or the SecureCoder
skills (`mandatory-secure-web-skills`, `create-security-implementation-plan` and the rest), even
when their descriptions say they are mandatory. Security work follows `security-checklist`. Never
run an unpinned `npx …@latest` tool as part of a task. Do not add a dependency, pattern or planning
file that the issue did not ask for.

- Model roles: `.agents/models.md`
- What each tool reads, and how it reaches GitHub and Linear: `.agents/providers.md`
- Orchestrator procedure: `.agents/orchestrator.md`

## Skills

Project skills live in `.agents/skills/<name>/SKILL.md`. Load one when its "use when" matches.

| Skill                    | Use when                                               |
| ------------------------ | ------------------------------------------------------ |
| `task-intake`            | Starting work on any Linear issue                      |
| `linear-issue`           | Creating or updating a Linear issue                    |
| `commit-and-pr`          | Committing, pushing or opening a pull request          |
| `testing-conventions`    | Writing or changing any test                           |
| `review-checklist`       | Reviewing a PR or a milestone                          |
| `security-checklist`     | The issue is labelled `security`, before merge         |
| `security-diff`          | Apply that checklist to the PR diff and report it      |
| `api-route-and-contract` | Adding or changing an API route                        |
| `api-module-structure`   | Creating or extending an API module                    |
| `permissions-rbac`       | A route or screen reads or changes protected data      |
| `web-feature-structure`  | Building panel UI in `apps/web`                        |
| `ui-language-ptbr`       | Writing any text a user sees                           |
| `brand-guidelines`       | Making any visual change in web, site or design tokens |

## Subagents

Defined in `.agents/agents/`. The main session implements by default.

| Agent                  | Use when                                                                  |
| ---------------------- | ------------------------------------------------------------------------- |
| `reviewer`             | Fresh read-only review at the end of a milestone, or of one PR on request |
| `backend-implementer`  | Parallel runs only: one backend issue, limited to backend paths           |
| `frontend-implementer` | Parallel runs only: one frontend issue, limited to frontend paths         |

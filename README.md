# Escolinha JP

Public homepage and internal system ("Hub Institucional") for Escolinha JP, a social track-and-field foundation in Rio Verde-GO.

- Design: [`docs/superpowers/specs/2026-11-12-escolinha-jp-system-design.md`](docs/superpowers/specs/2026-11-12-escolinha-jp-system-design.md)
- Data model: [`docs/database/schema.dbml`](docs/database/schema.dbml)
- Current plan: [`docs/superpowers/plans/`](docs/superpowers/plans/)

Code, docs and commits are in English. Everything the end user sees is in Brazilian Portuguese.

## Prerequisites

Node 24 LTS (`nvm use`), pnpm 10 (`corepack enable`), Docker.

## Setup

```bash
pnpm install        # also installs git hooks (lefthook)
```

## Scripts

| Command                 | What it does                             |
| ----------------------- | ---------------------------------------- |
| `pnpm dev`              | Runs api, web and site in watch mode     |
| `pnpm build`            | Builds every package and app             |
| `pnpm lint`             | ESLint (flat config) + typescript-eslint |
| `pnpm typecheck`        | TypeScript, strict                       |
| `pnpm test`             | Unit tests (Vitest)                      |
| `pnpm test:integration` | API integration tests (needs Docker)     |
| `pnpm format`           | Prettier                                 |

Local database for development: `docker compose -f deploy/compose.dev.yml up -d --wait` (Postgres on host port **54329**, to avoid clashing with other local databases), then `cp .env.example apps/api/.env`, `pnpm --filter @escolinha/api db:migrate` and `db:seed`.

### Local development

```bash
docker compose -f deploy/compose.dev.yml up -d --wait   # Postgres on :54329
cp .env.example apps/api/.env                           # first time only
pnpm --filter @escolinha/api db:migrate && pnpm --filter @escolinha/api db:seed
pnpm dev
```

| App                 | URL                                               |
| ------------------- | ------------------------------------------------- |
| API (+ Scalar docs) | http://localhost:3000 (`/api/docs`)               |
| Panel (Vite)        | http://localhost:5173 (proxies `/api` to the API) |
| Public site (Next)  | http://localhost:3100                             |

After changing API routes or schemas, run `pnpm api:spec && pnpm api:client` (or just `pnpm api:check` to verify nothing is stale) and commit the generated files in `packages/api-client`.

Commits must follow [Conventional Commits](https://www.conventionalcommits.org/) (enforced by commitlint).

## Repository layout

```
apps/api/        Fastify + Drizzle API
apps/web/        Panel (React + Vite, PWA)
apps/site/       Public homepage (Next.js)
packages/shared/ Zod schemas, permission matrix, pure rules
packages/api-client/  Generated from the OpenAPI spec (never edit by hand)
packages/design-tokens/  Theme tokens shared by web and site
deploy/          Compose files, Caddy snippets, deploy and backup scripts
docs/            Specs, plans, ADRs, data model, operations guides
```

## Environments and branches

| Environment           | URL                                            | Data      | Deployed from |
| --------------------- | ---------------------------------------------- | --------- | ------------- |
| Dev                   | local                                          | Seeded    | -             |
| Staging (homologação) | `hml.mateusdev.io`, `app-hml.mateusdev.io`     | Synthetic | `staging`     |
| Production            | `escolinhajp.com.br`, `app.escolinhajp.com.br` | Real      | `prod`        |

`dev` is the default branch (all PRs merge here, CI only). `staging` and `prod` are advanced by fast-forward promotion only, never by direct commits.

## Working with AI agents

- [`AGENTS.md`](AGENTS.md) is the single source of agent rules; `CLAUDE.md` only imports it.
- Project skills, subagents and templates live in `.agents/`. `.claude/` holds symlinks to them.
- `pnpm agents:check` (also in CI) fails when the folders, the symlinks and the `AGENTS.md` index disagree.

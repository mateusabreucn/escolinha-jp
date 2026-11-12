# M1 — Foundation (milestone spec)

> **Status:** draft for review · **Date:** 2026-11-12 · **Window:** Thu 11-12 – Fri 11-13 (evenings, ~5 h shared with M2)
> **Parent:** `2026-11-12-escolinha-jp-system-design.md`

## 1. Goal

At the end of M1, an empty but real system runs on staging over HTTPS, built and deployed by CI from the `staging` branch, with daily backups. Every later milestone only adds features; none needs to touch infrastructure.

**Not in M1:** authentication, any domain feature or table beyond `foundation_settings`, branding (logo pending), production deployment (M10).

## 2. Deliverables and acceptance criteria

### 2.1 Accounts and services (Mateus, with Claude's step-by-step guidance)

Do these first, on Thursday evening, because DNS and verification take time.

| # | Task | Done when |
|---|---|---|
| A1 | Staging domain (own domain, or Hostinger free domain if DNS records are editable) | Domain resolves; DNS managed in Cloudflare (or the registrar, if Cloudflare is not possible) |
| A2 | DNS records (DNS-only, not proxied): `hml`, `app-hml` → VPS IP | `dig` returns the VPS IP |
| A3 | Cloudflare R2: buckets `escolinha-staging-files` (private), `escolinha-public` (public, site images), `escolinha-backups` (private). Production files bucket created in M10 | Buckets exist; one API token per purpose, scoped to its bucket |
| A4 | R2 lifecycle rules on `escolinha-backups`: `daily/` 7 days, `weekly/` 28 days, `monthly/` 365 days | Rules visible in the dashboard |
| A5 | Resend: account, staging domain verified (SPF, DKIM), DMARC record `p=none` to start | Test email delivered to Mateus's inbox |
| A6 | GitHub: default branch `dev`; branches `staging` and `prod` created; Actions secrets set; GHCR enabled | Secrets listed in repo settings; branch protection applied where the plan allows |
| A7 | External uptime monitor on `https://app-hml.<domain>/api/health` | Monitor green; alert email configured |
| A8 | VPS snapshot of the clean server | Snapshot listed in Hostinger panel |

### 2.2 Monorepo and tooling

| # | Deliverable | Done when |
|---|---|---|
| R1 | pnpm workspaces + Turborepo; Node 24 LTS pinned (`.nvmrc`, `engines`, `packageManager`) | `pnpm install` and `pnpm turbo build` succeed from a clean clone |
| R2 | TypeScript strict base config shared by all packages | `pnpm typecheck` passes |
| R3 | ESLint (flat) + typescript-eslint, Prettier | `pnpm lint` passes |
| R4 | Conventional Commits (commitlint) + lefthook (pre-commit: lint-staged; commit-msg: commitlint) | A non-conforming commit message is rejected |
| R5 | Vitest configured at the root with per-package projects | `pnpm test` runs all unit tests |
| R6 | `README.md` (setup, scripts, environments, branch model) and `docs/adr/` with ADR-0001 monorepo, ADR-0002 OpenAPI contract, ADR-0003 environments and branches, ADR-0004 people model | Files exist and match the system spec |

### 2.3 Applications (skeletons)

| # | Deliverable | Done when |
|---|---|---|
| P1 | `apps/api`: Fastify 5, `fastify-type-provider-zod`, `@fastify/swagger`, `@fastify/helmet`, pino; env config validated by Zod (fails fast on missing vars); module folder convention; `GET /api/health` (checks DB) | Integration test for `/api/health` passes against Testcontainers Postgres |
| P2 | Drizzle + postgres.js; migration scripts (`db:generate`, `db:migrate`); first migration creates `foundation_settings` (single row) **without** `logo_file_id`, which is added in M3 together with the `files` table | `db:migrate` runs on a fresh database; seed script inserts the row |
| P3 | `packages/shared`: Zod v4, build and test setup | One sample unit test passes |
| P4 | `packages/api-client`: `pnpm api:spec` writes `openapi.json`; `pnpm api:client` generates client + TanStack Query hooks; `pnpm api:check` fails if regenerated output differs | CI job fails when `openapi.json` is stale (verified once deliberately) |
| P5 | `packages/design-tokens`: CSS variables (color, typography, spacing, radius, shadow) with a neutral placeholder palette; consumed by Tailwind v4 in web and site | Changing one token value changes both apps |
| P6 | `apps/web`: Vite + React + React Router + TanStack Query + Tailwind v4 + shadcn/ui base + vite-plugin-pwa (manifest, icons placeholder); mobile-first app shell (bottom navigation below `md`, sidebar above); placeholder login page and "Início" page in Portuguese; health status read through the generated client | App builds; PWA manifest valid; shell renders at 360 px and 1280 px |
| P7 | `apps/site`: Next.js App Router + Tailwind v4; placeholder home page in Portuguese; `output: 'standalone'` | Site builds; home renders |
| P8 | Local dev: `docker compose -f deploy/compose.dev.yml up` starts Postgres; `pnpm dev` runs api, web and site with the web dev server proxying `/api` | All three reachable locally |

### 2.4 Containers and deployment

| # | Deliverable | Done when |
|---|---|---|
| D1 | Multi-stage Dockerfiles: `api` (Node, non-root), `web` (static files served by Caddy file_server), `site` (Next.js standalone, non-root) | Images build in CI; each runs as non-root |
| D2 | `deploy/compose.staging.yml`: api, web, site, postgres; networks `proxy` (external) and `escolinha_staging` (internal); **no published ports**; memory and CPU limits on every service; healthchecks | `docker compose config` validates; `docker stats` shows limits |
| D3 | Caddy site blocks for `hml.<domain>` (→ site) and `app-hml.<domain>` (`/api/*` → api, rest → web), with security headers | HTTPS works on both hosts; SSL Labs grade A or better |
| D4 | VPS user `deploy`: no password, no general sudo, not in the `docker` group; SSH key with `restrict,command="/opt/escolinha/bin/deploy.sh"`; one `sudoers` rule for that script | Running any other command with the deploy key fails |
| D5 | `deploy.sh <env> <sha>`: validates inputs, pulls images, runs migrations (one-off api container), `up -d`, waits for health, prints result; non-zero exit on failure | Deploying the same SHA twice is a no-op; a failing healthcheck fails the job |
| D6 | Environment files on the VPS (`/opt/escolinha/staging/.env`, mode 600, owned by root); never in the repo | `gitleaks` clean; `.env.example` documents every variable |

### 2.5 CI/CD (GitHub Actions)

| # | Workflow | Done when |
|---|---|---|
| C1 | `ci.yml` on PRs and pushes to `dev`: install (cached), lint, typecheck, unit, integration (Testcontainers), build, `api:check`, gitleaks, `pnpm audit --audit-level=high`, Playwright smoke (mobile viewport) against the built apps | All jobs green on the initial PR |
| C2 | `deploy.yml` on push to `staging` (and `prod`, used from M10): build and push images to GHCR tagged with the SHA; SSH as `deploy` → `deploy.sh`; `prod` runs a backup first | A push to `staging` ends with the new SHA live and healthy |
| C3 | `promote.yml` (manual): target `staging` or `prod`; fast-forwards the target to its source (`dev` → `staging`, `staging` → `prod`); refuses if not a fast-forward | Promotion works; a diverged target is rejected |

### 2.6 Backups

| # | Deliverable | Done when |
|---|---|---|
| B1 | `backup.sh <env>`: `pg_dump -Fc` → compress → encrypt with **age** (public key on the VPS; private key kept offline by Mateus, plus a printed or password-manager copy) → upload with rclone to `daily/`; on Sundays also `weekly/`, on the 1st also `monthly/` | Object appears in the bucket with the expected prefix |
| B2 | Cron (root, 03:00) runs `backup.sh staging` | Two consecutive daily objects present |
| B3 | `docs/operations/restore.md`: step-by-step restore into a fresh database | Restore of a staging backup performed once and verified (row count of `foundation_settings`) |

### 2.7 Smoke test

The initial Playwright smoke test opens the panel at 360 px, sees the shell and the API health indicator "OK", and opens the site home page.

## 3. Order of work

**Thursday evening (2.5 h)**
1. A1–A2 (domain and DNS), A3–A5 (R2, Resend) — let DNS propagate.
2. R1–R5 and P1–P3 (Claude generates; Mateus reviews).
3. Push the first commit to `dev`.

**Friday evening (2.5 h, shared with M2)**
4. P4–P8, D1–D6, C1–C3.
5. First promotion to `staging`; verify HTTPS and health.
6. B1–B3, A6–A8.
7. M2 starts as soon as CI is green (it only adds files).

If Friday ends without a staging deploy, the remainder moves to Saturday morning before M3, and M3 starts with the backend while deployment is finished.

## 4. Definition of done

- A clean clone builds, tests and runs locally with documented commands.
- `dev` CI is green with all gates.
- `staging` serves the panel and site over HTTPS, deployed by CI using the restricted `deploy` user.
- Containers have resource limits and no published ports.
- A backup exists in R2, and one restore has been verified.
- The uptime monitor watches staging.
- README and ADR-0001 to ADR-0004 are committed.

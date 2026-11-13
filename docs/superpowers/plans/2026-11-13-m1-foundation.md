# M1 Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An empty but real Escolinha JP system (api, panel, site) runs on staging over HTTPS, built and deployed by CI from the `staging` branch, with daily encrypted backups.

**Architecture:** pnpm + Turborepo monorepo with three apps (`api` Fastify, `web` Vite PWA, `site` Next.js) and three packages (`shared`, `api-client` generated from OpenAPI, `design-tokens`). One container per app plus Postgres, behind the VPS's shared Caddy. GitHub Actions builds images to GHCR and deploys through a restricted SSH user.

**Tech Stack:** Node 24 LTS, pnpm 10, Turborepo, TypeScript strict, Fastify 5, Zod 4, Drizzle ORM + postgres.js, PostgreSQL 18, React 19 + Vite + React Router + TanStack Query, Tailwind CSS v4, shadcn/ui, vite-plugin-pwa, Next.js (App Router), @hey-api/openapi-ts, Vitest, Testcontainers, MSW, Playwright, Docker Compose, Caddy, age, rclone.

**Spec:** `docs/superpowers/specs/2026-11-12-m1-foundation-design.md` (parent: `docs/superpowers/specs/2026-11-12-escolinha-jp-system-design.md`)

**Linear:** project P-DEV-2, milestone "M1 — Foundation". Each task below is one Linear issue (ID in the heading) and one PR into `dev`.

## Global Constraints

- Code, comments, commits, docs in English. Every string a user sees is Brazilian Portuguese.
- Node `24` LTS (`.nvmrc` = `24`, `engines.node` = `>=24 <25`); `packageManager` pins the pnpm 10 version installed.
- Latest stable version of every dependency at install time; the lockfile pins them. Never `latest`/`*` ranges in `package.json`.
- TypeScript `strict: true`, `noUncheckedIndexedAccess: true`, ESM everywhere (`"type": "module"`).
- Package names: `@escolinha/api`, `@escolinha/web`, `@escolinha/site`, `@escolinha/shared`, `@escolinha/api-client`, `@escolinha/design-tokens`, `@escolinha/e2e`.
- Ports: api `3000`, web dev `5173`, site `3100`, web container `8080`.
- Staging hosts: `hml.mateusdev.io` (site), `app-hml.mateusdev.io` (panel + `/api`).
- Containers run as non-root, publish no ports, and have memory and CPU limits.
- Secrets only in environment variables or GitHub secrets. `.env*` files are git-ignored except `.env.example`.
- Commits follow Conventional Commits (`feat(api): ...`, `chore(infra): ...`). Branch name = Linear's suggested branch (`mateusabreucn/dev-<n>-<slug>`).
- Every task's tests must pass in CI before merge.

## Review Focus

1. **Missing or malformed environment variable at API start** → the process exits non-zero and the message names the variable. (Task 3)
2. **Database unreachable** → `GET /api/health` answers `503` with `{"status":"error","db":"error"}` instead of hanging or crashing. (Task 3)
3. **Unexpected input to the deploy gate** (extra words, `;`, wrong environment, short SHA) → rejected with exit code `2`, nothing deployed. (Task 9)
4. **Deep link refresh on the panel** (`https://app-hml.mateusdev.io/entrar`) → serves the SPA, not 404. (Task 10 smoke test)
5. **Promotion when the target branch has diverged** → workflow fails and does not force-push. (Task 11)

---

## Dependency map

```
T1 (human, start now) ─────────────────────────────┐
T2 bootstrap ─┬─ T3 api ── T4 contract ─┐          │
              ├─ T5 web shell ──────────┼─ T10 CI ─┼─ T11 deploy/promote + first staging deploy
              ├─ T6 site + local dev ───┘          │
              ├─ T7 ADRs (parallel-safe)           │
              ├─ T8 containers + Caddy ────────────┤
              ├─ T9 deploy gate + VPS user ────────┤
              └─ T12 backups ──────────────────────┘
```

Parallel-safe after T2: {T3→T4}, T5, T6, T7, T8, T9, T12 touch disjoint paths. T5's last step (API status indicator) needs T4 merged.

---

### Task 1 (DEV-70): Accounts and services setup (human)

Labels: `needs-human`, `infra`. Owner: Mateus, guided by Claude. Start Thursday evening; DNS needs time.

- [ ] **Step 1:** Add `mateusdev.io` to Cloudflare; switch nameservers at the registrar. Done when Cloudflare shows the zone "Active".
- [ ] **Step 2:** DNS records, **DNS only (grey cloud)**: `A hml` → VPS IP, `A app-hml` → VPS IP. Verify: `dig +short app-hml.mateusdev.io` prints the VPS IP.
- [ ] **Step 3:** R2: enable; create buckets `escolinha-staging-files` (private), `escolinha-public` (public access on), `escolinha-backups` (private). Create API tokens: `staging-files` (Object R/W on staging files), `public` (Object R/W on public), `backups-writer` (Object R/W on backups). Store credentials in the password manager.
- [ ] **Step 4:** R2 lifecycle on `escolinha-backups`: delete objects with prefix `daily/` after 7 days, `weekly/` after 28 days, `monthly/` after 365 days.
- [ ] **Step 5:** Resend: add domain `mateusdev.io` (sending subdomain `send`), add the SPF/DKIM records it lists to Cloudflare, add `TXT _dmarc` = `v=DMARC1; p=none; rua=mailto:<your email>`. Done when Resend shows "Verified" and a test email from the dashboard arrives.
- [ ] **Step 6:** VPS snapshot of the current clean server in the Hostinger panel.
- [ ] **Step 7:** healthchecks.io free account: create check `escolinha-backup-staging` (period 1 day, grace 2 hours); keep its ping URL for Task 12.

---

### Task 2 (DEV-71): Monorepo bootstrap and tooling

Labels: `sonnet`, `infra`, `agent-ready`. Covers spec R1–R5 and the README part of R6.

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `.nvmrc`, `.npmrc`, `.gitignore`, `.editorconfig`, `tsconfig.base.json`, `eslint.config.js`, `.prettierrc.json`, `.prettierignore`, `commitlint.config.js`, `lefthook.yml`, `vitest.config.ts`, `README.md`, `.env.example`
- Create: `packages/shared/{package.json,tsconfig.json,src/index.ts,src/cpf.ts,src/cpf.test.ts}`

**Interfaces:**
- Produces: root scripts `build`, `dev`, `lint`, `typecheck`, `test`, `test:integration`, `format` (all via `turbo run`); `tsconfig.base.json` extended by every package; `@escolinha/shared` exporting `isValidCpf(value: string): boolean`.

- [ ] **Step 1: Workspace skeleton.** `pnpm-workspace.yaml` lists `apps/*`, `packages/*`, `e2e`. `turbo.json` tasks: `build` (dependsOn `^build`, outputs `dist/**`, `.next/**`), `dev` (persistent, no cache), `lint`, `typecheck` (dependsOn `^build`), `test`, `test:integration` (no cache). `.gitignore` covers `node_modules`, `dist`, `.next`, `.turbo`, `coverage`, `playwright-report`, `test-results`, `.env*` with `!.env.example`.
- [ ] **Step 2: Write the failing test** `packages/shared/src/cpf.test.ts`:

```ts
describe('isValidCpf', () => {
  it('accepts a valid CPF with or without punctuation', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCpf('52998224725')).toBe(true);
  });
  it('rejects wrong check digits, repeated digits and wrong length', () => {
    expect(isValidCpf('529.982.247-24')).toBe(false);
    expect(isValidCpf('111.111.111-11')).toBe(false);
    expect(isValidCpf('5299822472')).toBe(false);
  });
});
```

- [ ] **Step 3: Run** `pnpm test` → FAIL (`isValidCpf` not defined).
- [ ] **Step 4: Implement** `isValidCpf(value: string): boolean` in `packages/shared/src/cpf.ts` (strip non-digits, length 11, reject all-equal digits, standard mod-11 check digits). Export from `src/index.ts`. Root `vitest.config.ts` uses `test.projects` = `['apps/*', 'packages/*']`.
- [ ] **Step 5: Run** `pnpm test` → PASS.
- [ ] **Step 6: Lint and format.** ESLint flat config with `typescript-eslint` recommended-type-checked + `eslint-config-prettier`; Prettier `{ "singleQuote": true, "printWidth": 100 }`. Run `pnpm lint && pnpm typecheck` → no errors.
- [ ] **Step 7: Commit hooks.** lefthook: `pre-commit` runs `lint-staged` (eslint --fix + prettier on staged files); `commit-msg` runs commitlint (`@commitlint/config-conventional`). Verify: `git commit --allow-empty -m "bad message"` is rejected; `git commit --allow-empty -m "chore: test hook"` passes (then `git reset HEAD~1`).
- [ ] **Step 8: README** with: prerequisites (Node 24, pnpm, Docker), `pnpm install`, `pnpm dev`, test commands, environments table and branch model (copy section 6 of the system spec in short form). `.env.example` starts with the API variables from Task 3.
- [ ] **Step 9: Commit** `chore(infra): bootstrap pnpm + turborepo monorepo with tooling`.

---

### Task 3 (DEV-72): API skeleton, config, database and health

Labels: `opus`, `api`, `db`, `agent-ready`. Covers spec P1, P2. Backend agent owns this.

**Files:**
- Create: `apps/api/{package.json,tsconfig.json,drizzle.config.ts,vitest.config.ts}`
- Create: `apps/api/src/config/env.ts`, `apps/api/src/config/env.test.ts`
- Create: `apps/api/src/app.ts`, `apps/api/src/server.ts`
- Create: `apps/api/src/db/client.ts`, `apps/api/src/db/schema/index.ts`, `apps/api/src/db/schema/foundation-settings.ts`, `apps/api/src/db/migrate.ts`, `apps/api/src/db/seed.ts`
- Create: `apps/api/src/modules/health/health.routes.ts`, `apps/api/src/modules/health/health.routes.int.test.ts`
- Create: `apps/api/test/helpers/test-database.ts`
- Create: `apps/api/drizzle/0000_*.sql` (generated)
- Create: `deploy/compose.dev.yml`

**Interfaces:**
- Produces:
  - `loadConfig(env: NodeJS.ProcessEnv): AppConfig` — throws `ConfigError` whose message lists every invalid variable. `AppConfig = { appEnv: 'development' | 'test' | 'staging' | 'production'; host: string; port: number; databaseUrl: string; logLevel: 'fatal'|'error'|'warn'|'info'|'debug'|'trace'; appVersion: string }`. Env names: `APP_ENV`, `HOST` (default `0.0.0.0`), `PORT` (default `3000`), `DATABASE_URL` (required, `postgres://` URL), `LOG_LEVEL` (default `info`), `APP_VERSION` (default `dev`).
  - `createDb(databaseUrl: string): { db: Db; close(): Promise<void> }`.
  - `buildApp(deps: { config: AppConfig; db: Db; logger?: boolean }): Promise<FastifyInstance>` — registers helmet, Zod type provider, OpenAPI via `@fastify/swagger` (title "Escolinha JP API", version from `appVersion`) and docs UI via `@scalar/fastify-api-reference` at `/api/docs` (enabled outside production), and modules under prefix `/api`. Does not listen.
  - Route `GET /api/health` → `200 { status: 'ok', db: 'ok', version }` or `503 { status: 'error', db: 'error', version }`; Zod response schemas for both; DB probe `select 1` with a 2 s timeout.
  - `startTestDatabase(): Promise<{ url: string; stop(): Promise<void> }>` — Testcontainers `postgres:18-alpine`, runs migrations before returning.
  - Scripts: `dev` (tsx watch), `build` (tsc → `dist`), `start` (`node dist/server.js`), `db:generate`, `db:migrate` (`node dist/db/migrate.js` in containers, `tsx src/db/migrate.ts` locally), `db:seed`, `test` (unit), `test:integration` (`*.int.test.ts`).
  - Table `foundation_settings`: `id integer primary key check (id = 1)`, `name varchar`, `cnpj varchar`, `address varchar`, `phone varchar`, `email varchar`, `low_attendance_threshold integer not null default 60`, `low_attendance_min_days integer not null default 3`. **No `logo_file_id`** (added in M3).

- [ ] **Step 1: Write failing config tests** (`env.test.ts`):
  - `loadConfig({ DATABASE_URL: 'postgres://u:p@localhost:5432/db', APP_ENV: 'test' })` returns `port: 3000`, `host: '0.0.0.0'`, `logLevel: 'info'`, `appVersion: 'dev'`.
  - `loadConfig({ APP_ENV: 'test' })` throws `ConfigError` with message containing `DATABASE_URL`.
  - `loadConfig({ DATABASE_URL: 'mysql://x', APP_ENV: 'test', PORT: 'abc' })` throws with message containing both `DATABASE_URL` and `PORT`.
- [ ] **Step 2: Run** `pnpm --filter @escolinha/api test` → FAIL.
- [ ] **Step 3: Implement** `loadConfig` with a Zod schema; `server.ts` catches `ConfigError`, prints it, `process.exit(1)`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Schema, migration, seed.** Define `foundation_settings` in Drizzle; `pnpm --filter @escolinha/api db:generate` creates `drizzle/0000_*.sql`. `seed.ts` inserts row `id = 1` with `on conflict do nothing` (idempotent). `deploy/compose.dev.yml`: `postgres:18-alpine`, port `5432:5432` (dev only), volume `pgdata-dev`, user/db `escolinha`.
- [ ] **Step 6: Write failing integration tests** (`health.routes.int.test.ts`, uses `startTestDatabase` and `app.inject`):
  - healthy DB → `200`, body `{ status: 'ok', db: 'ok', version: 'test-version' }` (config `appVersion: 'test-version'`).
  - after `await db.close()` (or a `createDb` pointed at a closed port) → `503`, body `{ status: 'error', db: 'error', version: 'test-version' }`, response within 3 s.
  - migrations created `foundation_settings`; running `seed` twice leaves exactly one row.
- [ ] **Step 7: Run** `pnpm --filter @escolinha/api test:integration` → FAIL.
- [ ] **Step 8: Implement** `createDb`, `buildApp`, health module, `migrate.ts` (drizzle `migrate()` then exit). Log with pino; never log `DATABASE_URL`.
- [ ] **Step 9: Run** → PASS. Manual: `docker compose -f deploy/compose.dev.yml up -d && pnpm --filter @escolinha/api db:migrate && pnpm --filter @escolinha/api dev`, then `curl localhost:3000/api/health` → `{"status":"ok",...}`; `curl localhost:3000/api/openapi.json` returns the OpenAPI document and `/api/docs` shows Scalar.
- [ ] **Step 10: Commit** `feat(api): fastify skeleton with config, drizzle and health check`.

---

### Task 4 (DEV-79): OpenAPI contract and generated client

Labels: `sonnet`, `contracts`, `agent-ready`. Blocked by Task 3. Covers spec P4.

**Files:**
- Create: `apps/api/src/scripts/export-openapi.ts`
- Create: `packages/api-client/{package.json,tsconfig.json,openapi-ts.config.ts,openapi.json,src/index.ts}` and generated `src/generated/**`
- Modify: root `package.json` (scripts `api:spec`, `api:client`, `api:check`)

**Interfaces:**
- Consumes: `buildApp`, `loadConfig` (Task 3).
- Produces:
  - `pnpm api:spec` → writes `packages/api-client/openapi.json` (keys sorted, 2-space indent, trailing newline) by building the app with a dummy `DATABASE_URL` and calling `app.swagger()`; no DB connection is opened.
  - `pnpm api:client` → `@hey-api/openapi-ts` with plugins `@hey-api/client-fetch` and `@tanstack/react-query`, output `packages/api-client/src/generated`, base URL `/api` stripped from paths (`baseUrl` set by the consumer).
  - `pnpm api:check` → runs both, then `git diff --exit-code -- packages/api-client` (non-zero when stale).
  - `@escolinha/api-client` re-exports the generated SDK, including `getApiHealthOptions()` (TanStack Query options for `GET /api/health`) and the `client` instance (`client.setConfig({ baseUrl })`).

- [ ] **Step 1:** Implement `export-openapi.ts` and the three scripts.
- [ ] **Step 2: Verify** `pnpm api:spec && pnpm api:client` produces `openapi.json` containing path `/api/health` and generated `getApiHealthOptions`.
- [ ] **Step 3: Verify staleness detection:** add a dummy `description` to the health route schema without regenerating; `pnpm api:check` exits non-zero; revert; exits `0`.
- [ ] **Step 4:** Mark `src/generated/**` as generated: excluded from ESLint and Prettier, `linguist-generated=true` in `.gitattributes`.
- [ ] **Step 5: Commit** `feat(contracts): openapi export and generated api client`.

---

### Task 5 (DEV-73): Design tokens and panel shell (PWA)

Labels: `sonnet`, `web`, `agent-ready`. Covers spec P5, P6. Frontend agent; never edits `apps/api` or the schema. Load `design-taste-frontend` and `responsive-design`.

**Files:**
- Create: `packages/design-tokens/{package.json,src/tokens.css,src/theme.css,src/tokens.test.ts}`
- Create: `apps/web/{package.json,tsconfig.json,vite.config.ts,vitest.config.ts,index.html,components.json}`
- Create: `apps/web/src/{main.tsx,router.tsx,index.css}`
- Create: `apps/web/src/components/app-shell/{app-shell.tsx,app-shell.test.tsx,nav-items.ts}`
- Create: `apps/web/src/components/api-status/{api-status.tsx,api-status.test.tsx}`
- Create: `apps/web/src/pages/{home-page.tsx,login-page.tsx}`
- Create: `apps/web/src/test/{setup.ts,msw-server.ts}`
- Create: `apps/web/public/icons/{icon-192.png,icon-512.png,maskable-512.png}` (placeholder "JP" mark)

**Interfaces:**
- Consumes: `getApiHealthOptions`, `client` from `@escolinha/api-client` (Task 4).
- Produces:
  - `tokens.css`: `:root` CSS variables `--color-primary`, `--color-primary-foreground`, `--color-background`, `--color-foreground`, `--color-muted`, `--color-muted-foreground`, `--color-border`, `--color-success`, `--color-danger`, `--font-sans`, `--radius-sm`, `--radius-md`, `--radius-lg`, `--shadow-sm`, `--shadow-md`. Neutral placeholder palette (branding replaces values later, names never change).
  - `theme.css`: Tailwind v4 `@theme inline` mapping the variables to utilities (`bg-primary`, `text-foreground`, `rounded-md`, …). Both web and site import `@escolinha/design-tokens/theme.css`.
  - Routes: `/` → `HomePage` (title "Início"), `/entrar` → `LoginPage` (placeholder form, fields "E-mail" and "Senha", button "Entrar", disabled with note "Login disponível em breve").
  - `<AppShell>`: header with "Escolinha JP"; below 768 px a fixed bottom nav (items from `nav-items.ts`, touch targets ≥ 44 px); at ≥ 768 px a left sidebar with the same items. Only item for now: "Início".
  - `<ApiStatus>`: shows "API: OK" when health returns `status: 'ok'`, "API: indisponível" on error or 503.
  - PWA manifest: `name` "Escolinha JP", `short_name` "Escolinha JP", `lang` "pt-BR", `display` "standalone", `start_url` "/", `theme_color` and `background_color` matching the token values. Service worker `registerType: 'autoUpdate'`, no runtime caching of `/api/*`.
  - Vite dev server proxies `/api` → `http://localhost:3000`; `preview.proxy` the same (used by E2E).

- [ ] **Step 1: Failing token test** (`tokens.test.ts`): reads `tokens.css` and asserts every variable name listed above is declared under `:root`.
- [ ] **Step 2: Run** → FAIL. **Step 3:** write `tokens.css` and `theme.css`. **Step 4: Run** → PASS.
- [ ] **Step 5: Failing shell tests** (`app-shell.test.tsx`, Testing Library): renders "Escolinha JP"; nav contains a link "Início" with `href="/"`; the nav link element has `min-height` class mapping to ≥ 44 px (`min-h-11`).
- [ ] **Step 6: Run** → FAIL. **Step 7:** implement Vite app, router, `AppShell`, pages (shadcn/ui `button`, `input`, `label`, `card` added via CLI into `src/components/ui`). **Step 8: Run** → PASS.
- [ ] **Step 9: Failing status tests** (`api-status.test.tsx`, MSW): handler returns `200 {status:'ok',db:'ok',version:'x'}` → text "API: OK"; handler returns `503 {status:'error',db:'error',version:'x'}` → text "API: indisponível".
- [ ] **Step 10: Run** → FAIL. **Step 11:** implement `ApiStatus` with `useQuery(getApiHealthOptions())`; render it on `HomePage`. **Step 12: Run** → PASS.
- [ ] **Step 13: Verify** `pnpm --filter @escolinha/web build` succeeds and `dist/manifest.webmanifest` has the values above. Manual: `pnpm dev`, check 360 px and 1280 px layouts in the browser.
- [ ] **Step 14: Commit** `feat(web): design tokens and mobile-first PWA shell`.

---

### Task 6 (DEV-74): Site skeleton and local dev orchestration

Labels: `haiku`, `site`, `agent-ready`. Covers spec P7, P8.

**Files:**
- Create: `apps/site/{package.json,tsconfig.json,next.config.ts,postcss.config.mjs}`, `apps/site/src/app/{layout.tsx,page.tsx,globals.css}`
- Modify: root `package.json` (`dev` runs api, web, site in parallel through turbo)

**Interfaces:**
- Produces: Next.js App Router site, `output: 'standalone'`, `dev`/`start` on port `3100`; `<html lang="pt-BR">`; metadata title "Escolinha JP"; home page with `<h1>Escolinha JP</h1>` and paragraph "Site em construção."; imports `@escolinha/design-tokens/theme.css`.

- [ ] **Step 1:** Create the app; `pnpm --filter @escolinha/site build` succeeds and `.next/standalone` exists.
- [ ] **Step 2:** `pnpm dev` (with dev Postgres up) serves api `:3000`, web `:5173`, site `:3100`; README "Local development" section updated with the exact commands.
- [ ] **Step 3: Commit** `feat(site): next.js skeleton and local dev orchestration`.

---

### Task 7 (DEV-75): Architecture decision records

Labels: `haiku`, `agent-ready`. Parallel-safe. Covers spec R6 (ADRs).

**Files:** Create `docs/adr/0000-template.md`, `0001-monorepo.md`, `0002-openapi-contract.md`, `0003-environments-and-branches.md`, `0004-people-model.md`.

- [ ] **Step 1:** Each ADR has Status (Accepted, 2026-11-12), Context, Decision, Consequences; content taken from decisions D3/D7 (0001), D6 (0002), D17 + section 6 (0003), D8–D10 (0004) of the system spec. Max ~40 lines each.
- [ ] **Step 2: Commit** `docs: initial architecture decision records`.

---

### Task 8 (DEV-76): Container images, staging compose and Caddy

Labels: `sonnet`, `infra`, `agent-ready`. Covers spec D1–D3, D6.

**Files:**
- Create: `deploy/docker/api.Dockerfile`, `deploy/docker/web.Dockerfile`, `deploy/docker/web.Caddyfile`, `deploy/docker/site.Dockerfile`, `.dockerignore`
- Create: `deploy/compose.staging.yml`, `deploy/staging.env.example`
- Create: `deploy/caddy/escolinha-staging.caddy`

**Interfaces:**
- Produces:
  - Images `ghcr.io/mateusabreucn/escolinha-{api,web,site}:<sha>`. Builds use repo root as context and `turbo prune <pkg> --docker`.
  - `api`: Node 24 slim, user `node`, `CMD ["node","dist/server.js"]`, healthcheck `node -e` fetch of `http://127.0.0.1:3000/api/health`.
  - `web`: build stage runs `vite build`; runtime `caddy:2-alpine` as user `65534`, `XDG_DATA_HOME=/tmp/caddy`, listens `:8080`, `try_files {path} /index.html`, `Cache-Control: no-cache` for `index.html` and the service worker, long cache for hashed assets.
  - `site`: Next standalone, user `node`, port `3100`.
  - `compose.staging.yml` (project name `escolinha-staging`, image tag from `${IMAGE_TAG}`):

| Service | Networks (aliases on `proxy`) | Limits | Notes |
|---|---|---|---|
| `postgres` (`postgres:18-alpine`) | `internal` | 1 GB, 1.0 CPU | volume `pgdata`, healthcheck `pg_isready`, `POSTGRES_USER`/`POSTGRES_DB` = `escolinha`, password from `.env` |
| `migrate` (api image) | `internal` | 256 MB, 0.5 CPU | `profiles: ["migrate"]`, command `node dist/db/migrate.js` |
| `api` | `internal`, `proxy` (`escolinha-staging-api`) | 512 MB, 1.0 CPU | `env_file: .env`, depends on healthy postgres |
| `web` | `proxy` (`escolinha-staging-web`) | 128 MB, 0.5 CPU | |
| `site` | `internal`, `proxy` (`escolinha-staging-site`) | 384 MB, 0.5 CPU | `API_INTERNAL_URL=http://api:3000` |

    No `ports:` anywhere. `internal` is a project network; `proxy` is `external: true`. All services `restart: unless-stopped`.
  - `escolinha-staging.caddy`: `hml.mateusdev.io` → `escolinha-staging-site:3100`; `app-hml.mateusdev.io` → `handle /api/*` → `escolinha-staging-api:3000`, `handle` → `escolinha-staging-web:8080`. Headers on both: `Strict-Transport-Security "max-age=31536000"`, `X-Content-Type-Options nosniff`, `Referrer-Policy strict-origin-when-cross-origin`, `X-Frame-Options DENY`, `Permissions-Policy "camera=(), microphone=(), geolocation=()"`, `X-Robots-Tag "noindex, nofollow"` (staging only), `-Server`. CSP is added in M3 with auth.

- [ ] **Step 1:** Write the Dockerfiles and `.dockerignore`; build all three locally: `docker build -f deploy/docker/api.Dockerfile -t escolinha-api:local .` (same for web, site). Verify non-root: `docker run --rm --entrypoint id escolinha-api:local` prints a non-zero uid.
- [ ] **Step 2:** Write `compose.staging.yml`; verify `IMAGE_TAG=local docker compose -f deploy/compose.staging.yml config` succeeds and `grep -c "ports:" deploy/compose.staging.yml` prints `0`.
- [ ] **Step 3:** Write the Caddy snippet and `deploy/staging.env.example` (every API variable from Task 3, with `APP_ENV=staging`).
- [ ] **Step 4: Commit** `chore(infra): container images, staging compose and caddy config`.

---

### Task 9 (DEV-77): Restricted deploy user and deploy script

Labels: `opus`, `infra`, `security`, `agent-ready` (scripts) + `needs-human` (VPS steps). Covers spec D4, D5.

**Files:**
- Create: `deploy/bin/deploy-gate.sh`, `deploy/bin/deploy.sh`, `deploy/tests/deploy-gate.test.sh`
- Create: `docs/operations/vps-deploy-user.md`

**Interfaces:**
- Produces:
  - `deploy-gate.sh` (runs as `deploy`, set as the SSH forced command): reads `$SSH_ORIGINAL_COMMAND`, accepts **exactly** `deploy <env> <sha>` where `env` ∈ {`staging`, `prod`} and `sha` matches `^[0-9a-f]{40}$`; otherwise prints `rejected` to stderr and exits `2`. On success `exec sudo /opt/escolinha/bin/deploy.sh "$env" "$sha"`. With `DEPLOY_GATE_DRY_RUN=1` it prints the command it would exec instead.
  - `deploy.sh <env> <sha>` (root via one sudoers rule): re-validates arguments (exit `2`), `cd /opt/escolinha/<env>`, if `.deployed` equals `<sha>` and api is healthy → print `already deployed` and exit `0`; for `prod` runs `/opt/escolinha/bin/backup.sh prod` first; `docker compose pull`; `docker compose run --rm migrate`; `docker compose up -d --remove-orphans`; waits up to 90 s for `api` health `healthy`; on success writes `<sha>` to `.deployed`, prints `deployed <env> <sha>`; on timeout prints `health check failed` and exits `1`. `set -euo pipefail`; no `eval`.
  - VPS layout: `/opt/escolinha/bin/` (root:root 755), `/opt/escolinha/staging/{compose.yml,.env}` (`.env` root:root 600).
  - `authorized_keys` for `deploy`: `restrict,command="/opt/escolinha/bin/deploy-gate.sh" ssh-ed25519 <key> github-actions`.
  - `/etc/sudoers.d/escolinha-deploy`: `deploy ALL=(root) NOPASSWD: /opt/escolinha/bin/deploy.sh`.

- [ ] **Step 1: Write failing gate tests** (`deploy-gate.test.sh`, plain bash, runs the gate with `DEPLOY_GATE_DRY_RUN=1`, asserts exit code and output):

| `SSH_ORIGINAL_COMMAND` | Expected |
|---|---|
| `deploy staging <40 hex>` | exit 0, prints `sudo /opt/escolinha/bin/deploy.sh staging <sha>` |
| `deploy prod <40 hex>` | exit 0 |
| `deploy staging abc123` | exit 2 |
| `deploy dev <40 hex>` | exit 2 |
| `deploy staging <40 hex> extra` | exit 2 |
| `deploy staging <40 hex>; rm -rf /` | exit 2 |
| `bash` | exit 2 |
| (unset) | exit 2 |

- [ ] **Step 2: Run** `bash deploy/tests/deploy-gate.test.sh` → FAIL.
- [ ] **Step 3: Implement** both scripts. **Step 4: Run** → PASS; `shellcheck deploy/bin/*.sh` → no findings.
- [ ] **Step 5: Write** `docs/operations/vps-deploy-user.md`: exact commands to create `deploy` (`adduser --disabled-password`), install scripts, `authorized_keys` line, sudoers file validated with `visudo -cf`, root `docker login ghcr.io` with a read-only `read:packages` token, install Caddy snippet into `/opt/caddy` and reload, and the verification: `ssh -i key deploy@vps "ls"` → `rejected`.
- [ ] **Step 6 (human):** Mateus runs the doc on the VPS. Done when the `ls` verification prints `rejected`.
- [ ] **Step 7: Commit** `chore(infra): restricted deploy gate and deploy script`.

---

### Task 10 (DEV-80): CI pipeline and smoke test

Labels: `sonnet`, `infra`, `agent-ready`. Blocked by Tasks 4, 5, 6. Covers spec C1 and section 2.7.

**Files:**
- Create: `.github/workflows/ci.yml`
- Create: `e2e/{package.json,playwright.config.ts,tests/smoke.spec.ts}`
- Create: `.github/dependabot.yml` (npm + github-actions, weekly)

**Interfaces:**
- Consumes: root scripts (Task 2), `api:check` (Task 4), web/site build and start (Tasks 5, 6), `deploy-gate.test.sh` (Task 9).
- Produces: workflow `ci` on `pull_request` and `push` to `dev`, jobs:
  - `quality`: pnpm install (cache), `lint`, `typecheck`, `test`, `build`, `api:check`, `shellcheck deploy/bin/*.sh`, `bash deploy/tests/*.test.sh`.
  - `integration`: `pnpm test:integration` (Testcontainers on the runner's Docker).
  - `e2e`: service `postgres:18-alpine`; migrate + seed; Playwright `webServer` starts api (`:3000`), web `vite preview` (`:4173`, proxy `/api`), site (`:3100`); runs projects `mobile` (viewport 360×780, default) and `desktop` (1280×800); uploads report on failure.
  - `security`: `gitleaks/gitleaks-action`, `pnpm audit --audit-level=high`.
- Smoke tests (`smoke.spec.ts`):
  - panel `/` shows "Escolinha JP" and "API: OK";
  - direct navigation to `/entrar` shows the "Entrar" button (SPA deep link);
  - site `/` shows heading "Escolinha JP".

- [ ] **Step 1:** Write `smoke.spec.ts` and `playwright.config.ts`; run locally `pnpm --filter @escolinha/e2e test` → PASS (dev Postgres up).
- [ ] **Step 2:** Write `ci.yml` and `dependabot.yml`; open the PR; all four jobs green.
- [ ] **Step 3: Verify gates bite:** push a commit with a stale `openapi.json` → `quality` fails; revert.
- [ ] **Step 4: Commit** `ci: quality, integration, e2e smoke and security jobs`.

---

### Task 11 (DEV-81): Deploy and promote workflows; first staging deploy

Labels: `opus`, `infra`, `security`, `agent-ready` + `needs-human` (GitHub settings). Blocked by Tasks 8, 9, 10. Covers spec C2, C3, A6, A7.

**Files:**
- Create: `.github/workflows/deploy.yml`, `.github/workflows/promote.yml`

**Interfaces:**
- Consumes: Dockerfiles and compose (Task 8), deploy gate (Task 9).
- Produces:
  - `deploy.yml`: triggers `push` to `staging`/`prod` **and** `workflow_call` (inputs `environment`, `sha`). Job `images` (matrix `api`, `web`, `site`): buildx, push `ghcr.io/mateusabreucn/escolinha-<app>:<sha>` (permissions `packages: write`). Job `deploy` (GitHub environment = target): writes `VPS_KNOWN_HOSTS`, runs `ssh -i key deploy@$VPS_HOST "deploy <env> <sha>"`; fails if the output lacks `deployed` or `already deployed`.
  - `promote.yml`: `workflow_dispatch` input `target` ∈ {`staging`, `prod`}; source = `dev` for staging, `staging` for prod. Fails unless `git merge-base --is-ancestor origin/<target> origin/<source>`; then `git push origin origin/<source>:refs/heads/<target>` (never `--force`); then calls `deploy.yml` via `workflow_call` with the source SHA (pushes made with `GITHUB_TOKEN` do not trigger `push` workflows).
  - Secrets per environment: `VPS_HOST`, `VPS_KNOWN_HOSTS`, `DEPLOY_SSH_KEY`.

- [ ] **Step 1 (human):** GitHub: default branch `dev`, delete `main`; create branches `staging` and `prod` from `dev`; environments `staging` and `prod` with the secrets above (`prod` with a required reviewer if the plan allows); branch protection on `dev` (PR + `ci` required) where available; Actions "Read and write permissions".
- [ ] **Step 2 (human):** On the VPS, put `compose.yml` (from `deploy/compose.staging.yml`) and `.env` into `/opt/escolinha/staging/`.
- [ ] **Step 3:** Write both workflows.
- [ ] **Step 4: Verify** the divergence guard: commit directly to a scratch branch `promote-test-target`, run the guard logic against it with `dev` as source → fails; delete the scratch branch.
- [ ] **Step 5: First deploy:** run `promote` with `target=staging`. Done when `curl -s https://app-hml.mateusdev.io/api/health` returns `"status":"ok"` with `version` = the SHA, `https://hml.mateusdev.io` shows "Site em construção.", and SSL Labs grades both hosts A or better.
- [ ] **Step 6 (human):** uptime monitor on `https://app-hml.mateusdev.io/api/health` with email alert.
- [ ] **Step 7: Commit** `ci: image build, ssh deploy and fast-forward promotion`.

---

### Task 12 (DEV-78): Encrypted backups and restore drill

Labels: `opus`, `infra`, `security`, `agent-ready` + `needs-human` (VPS steps). Covers spec B1–B3.

**Files:**
- Create: `deploy/bin/backup.sh`, `deploy/bin/restore-check.sh`, `deploy/tests/backup-prefixes.test.sh`
- Create: `docs/operations/backup-and-restore.md`

**Interfaces:**
- Produces:
  - `backup_prefixes <YYYY-MM-DD>` (function in `backup.sh`, sourced by the test): prints `daily`, plus `weekly` on Sundays, plus `monthly` on day 01, one per line.
  - `backup.sh <env>`: `docker compose -p escolinha-<env> exec -T postgres pg_dump -U escolinha -Fc escolinha` | `age -R /opt/escolinha/backup/age.pub` | `rclone rcat r2:escolinha-backups/daily/<env>/<env>-<UTC yyyymmddTHHMMSSZ>.dump.age`; then server-side `rclone copyto` to the `weekly/` and `monthly/` prefixes returned by `backup_prefixes`; on success `curl -fsS` the heartbeat URL from `/opt/escolinha/backup/<env>.heartbeat`; any failure exits non-zero (no heartbeat → healthchecks.io alerts).
  - `restore-check.sh <env> <object-key>`: downloads the object, decrypts with the private key passed via `AGE_IDENTITY_FILE`, restores into a throwaway `postgres:18-alpine` container, prints `select count(*) from foundation_settings`, removes the container.
  - Cron (`/etc/cron.d/escolinha-backup`): `0 3 * * * root /opt/escolinha/bin/backup.sh staging >> /var/log/escolinha-backup.log 2>&1`.

- [ ] **Step 1: Failing prefix tests:** `2026-11-13` (Fri) → `daily`; `2026-11-15` (Sun) → `daily weekly`; `2026-12-01` (Tue) → `daily monthly`; `2026-11-01` (Sun) → `daily weekly monthly`.
- [ ] **Step 2: Run** `bash deploy/tests/backup-prefixes.test.sh` → FAIL. **Step 3:** implement. **Step 4: Run** → PASS; `shellcheck` clean.
- [ ] **Step 5:** Write `backup-and-restore.md`: install `age` and `rclone` on the VPS, `age-keygen` **on Mateus's machine** (private key never on the VPS; copy in the password manager), public key to `/opt/escolinha/backup/age.pub`, rclone R2 remote with the `backups-writer` token, cron file, restore procedure.
- [ ] **Step 6 (human):** run the doc on the VPS; run `backup.sh staging` once by hand → object present under `daily/staging/`, heartbeat green.
- [ ] **Step 7 (human):** `restore-check.sh staging <key>` on Mateus's machine prints `1`. Record date and result in the doc's "Restore log".
- [ ] **Step 8: Commit** `chore(infra): encrypted daily backups and restore check`.

---

## Definition of done (M1)

All twelve Linear issues Done, and the spec's section 4 checklist holds: clean clone builds and tests; `dev` CI green with all gates; staging serves panel and site over HTTPS via the restricted deploy user; containers limited and unpublished; one backup in R2 and one verified restore; uptime monitor active; README and ADR-0001…0004 committed.

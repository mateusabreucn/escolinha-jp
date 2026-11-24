# M3 — Identity & Access (milestone spec)

> **Status:** draft for review · **Date:** 2026-11-23 · **Window:** Mon 11-23 – Tue 11-24
> **Parent:** `2026-11-12-escolinha-jp-system-design.md` (§3 access model, §4.1, §5.2, §7 security)
> **Data model:** `docs/database/schema.dbml` v0.4 (tables `people` … `email_outbox`)
> **Execution:** another session implements the issues below. This spec doubles as the plan: §7
> gives the order and the interfaces each task produces. No separate plan document.

## 1. Goal

At the end of M3, a person can be invited by email, set a password, log in to the panel, and see
only what their roles allow. An admin manages users and roles, and reads an audit report of who
changed what. Every later milestone builds on this: each new route calls the same `can()`,
requires the same session, and writes the same audit entries.

**Why now:** M3 is on the critical path (M1 → M3 → M4 → M5 → M6) and the schedule is about 9 days
behind. M4's enrollment approval creates people and users and sends invites; it cannot start
until this exists.

## 2. Scope

**In M3:**

- Tables `people`, `users`, `user_roles`, `auth_sessions`, `user_tokens`, `audit_logs`,
  `email_outbox`.
- `can()` and the policy registry in `packages/shared`, with the stored roles.
- Login, logout, current user, session cookie, session list and revocation.
- Invite acceptance and password reset by email (single-use, expiring tokens).
- Email outbox with a Resend sender, pt-BR templates and a non-production allowlist.
- Users and roles administration (admin only) and a bootstrap path for the first admin.
- Audit helper, append-only `audit_logs`, and the admin "Relatório de auditoria" with CSV export.
- Panel: login, invite, forgot/reset password, route guard, users admin, "Minha conta"
  (sessions), audit report.
- Rate limits on login, reset and invite acceptance; trust `X-Forwarded-For` only from Caddy
  (DEV-83).
- One shared API error shape.

**Moved to M4 (decision M3-D1, below):** file uploads (`files`, R2) and the context switcher.
Both are first used in M4 (documents, athlete photo, guardians), and both need tables M4 creates
(`athletes`, `athlete_guardians`). Building them now means building against data that doesn't
exist yet.

**Not in M3:** athletes, guardians, coaches (M4/M5); derived roles return nothing until M4 adds
the tables; login by CPF; two-factor authentication; social login; account self-registration
(people enter through invites and, from M4, through enrollment approval).

**Anti-goals** (a failure even if it "works"):

- Any route that reads or writes protected data without a server-side `can()` check.
- Any response that says whether an email has an account (login, forgot password).
- A session token, password, reset/invite token or health/socioeconomic value in logs, audit
  entries, error messages or URLs that reach server logs.
- A permission rule that exists only in the panel.

## 3. Decisions

From the system spec (not reopened): one login per person, email + password, argon2id; stored
roles `admin`, `management`, `coach`; derived roles `athlete`, `guardian`; `can(user, action,
resource)` in `packages/shared`; API is the authority; cookie `httpOnly`, `Secure`,
`SameSite=Strict`, same origin, no CORS; session tokens stored hashed; audit append-only with
sensitive values redacted; rate limits on login, reset and enrollment.

Made for M3 (tech lead's calls, reviewable by Mateus):

| #      | Decision                                                                                                                                                                                                                                                                 |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M3-D1  | File uploads and the context switcher move to M4, where they are first used.                                                                                                                                                                                             |
| M3-D2  | Sessions: 32 random bytes (base64url) in the cookie, SHA-256 in `auth_sessions.token_hash`. Sliding expiry of 30 days, extended at most once per hour on use. Revoked on logout, on password reset (all sessions), on deactivation (all sessions).                      |
| M3-D3  | Cookie name `__Host-jp_session` in staging and production, `jp_session` in development and test (browsers reject `__Host-` without HTTPS). `Path=/`, no `Domain`.                                                                                                        |
| M3-D4  | CSRF: `SameSite=Strict`, plus every non-GET `/api` request must carry an `Origin` header equal to the app origin (`APP_URL`). Otherwise 403.                                                                                                                             |
| M3-D5  | Passwords: 8 to 128 characters, with at least one uppercase letter, one lowercase letter, one digit and one special character (Unicode classes: `\p{Lu}`, `\p{Ll}`, `\p{Nd}`, special = not a letter, digit or whitespace), and not equal to the email (case and surrounding spaces ignored). Mateus's decision of 2026-11-24, replacing the earlier "10 to 128, no composition rules". One rule in `packages/shared` (`passwordProblem`, `passwordRequirements`, `newPasswordSchema`), so the panel shows the same checklist; the API answers every refusal with 400 `weak_password` and a pt-BR message naming what is missing. argon2id via `@node-rs/argon2` with its defaults. Login with an unknown email still runs one hash, so timing doesn't reveal accounts. |
| M3-D6  | Tokens (`user_tokens`): 32 random bytes, stored hashed. Invite valid 7 days, reset valid 1 hour. Single use. Creating a new token of a type invalidates the user's unused tokens of that type.                                                                           |
| M3-D7  | Tokens travel in the URL **fragment** (`/convite#token=…`, `/redefinir-senha#token=…`), so they never reach Caddy or API access logs. The panel reads the fragment and POSTs the token.                                                                                  |
| M3-D8  | "Forgot password" always answers 204. An active user gets a reset email; an invited user gets a fresh invite; an unknown or inactive email gets nothing.                                                                                                                 |
| M3-D9  | Rate limits, in memory (the API is one instance): login 10/min per IP, and 5 **failures** per 15 min per **(email, IP) pair**, so an attacker elsewhere can't lock the real user out; a successful login clears that pair's counter. Unknown emails count the same way, and the 429 looks identical for known and unknown emails. Forgot password 5/hour per IP; invite accept and reset 10/hour per IP. Over a limit → 429 with the shared error shape. `@fastify/rate-limit` covers the per-IP limits; the per-pair counter is a small custom in-memory store. |
| M3-D10 | `audit_logs` is append-only through a database trigger that raises on `UPDATE` and `DELETE`. Splitting the app and migration database roles stays in DEV-82 (M10).                                                                                                     |
| M3-D11 | First admin: the idempotent seed reads `BOOTSTRAP_ADMIN_EMAIL` (and optional `BOOTSTRAP_ADMIN_NAME`). If set and no user holds `admin`, it creates the person, an invited user with `admin`, and queues the invite. Otherwise it does nothing.                            |
| M3-D12 | Email: `EMAIL_DRIVER` = `resend` or `log`. The outbox payload holds only the raw token, never the link: the worker builds the link from `APP_URL` at send time. The token stays in the payload only until delivery: after a `resend` send, a suppression or the final failed attempt, the worker removes it. `log` (development and test only; config rejects it in staging and production) logs the email without the token and **keeps** the payload, so the E2E test can read the token from `email_outbox` and build the link itself. Outside production, `resend` sends only to addresses in `EMAIL_ALLOWLIST`; others are marked `suppressed` (new `email_status` value). |
| M3-D13 | Only admins manage users and roles. Guards: an admin can't deactivate themselves or remove their own `admin` role, and the last active admin can't lose `admin`.                                                                                                        |
| M3-D14 | Policies live in `packages/shared/src/permissions/policies/<module>.ts`. The registry is `packages/shared/src/permissions/registry.ts`: adding a module is one import line there plus its own file.                                                                    |
| M3-D15 | Shared error body: `{ error: { code: string, message: string } }`, `code` in English snake_case (`unauthorized`, `forbidden`, `not_found`, `validation_failed`, `rate_limited`, `invalid_token`, …), `message` in pt-BR for the panel to show. One Zod schema, reused. |

## 4. Users and screens

| Who            | Can do in M3                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Anyone         | Open `/entrar`, `/esqueci-a-senha`, `/redefinir-senha#token=…`, `/convite#token=…`                                       |
| Logged-in user | Home, "Minha conta" (`/minha-conta`: name, email, own sessions, "Sair de todos os dispositivos"), logout                 |
| Admin          | "Usuários" (`/usuarios`: list, invite, edit roles, deactivate/reactivate, resend invite), "Auditoria" (`/auditoria`)    |

Management and coach users can log in and see home and "Minha conta"; their own screens arrive in
M4 and M5. Navigation shows only what `can()` allows.

## 5. API surface

All under `/api`. Every route declares schemas for every status, including the shared error
shape. "Session" = a valid session cookie; without one → 401.

| Method + path                               | Who                  | Does                                                                                     |
| ------------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------- |
| `POST /auth/login`                          | Public, rate-limited | Email + password → sets cookie, 200 with the current user. Wrong pair → 401, one message |
| `POST /auth/logout`                         | Session              | Revokes this session, clears cookie, 204                                                 |
| `GET /auth/me`                              | Session              | Current user: id, person name, email, stored roles, derived roles (empty in M3)          |
| `GET /auth/sessions`                        | Session              | Own active sessions (created, last used, IP, user agent, `current` flag)                 |
| `DELETE /auth/sessions/:id`                 | Session (own only)   | Revokes one own session; another user's id → 404                                        |
| `DELETE /auth/sessions`                     | Session              | Revokes all own sessions except the current one                                          |
| `POST /auth/invite/accept`                  | Public, rate-limited | Token + password → user active, logs in (sets cookie)                                    |
| `POST /auth/password/forgot`                | Public, rate-limited | Email → always 204 (M3-D8)                                                               |
| `POST /auth/password/reset`                 | Public, rate-limited | Token + password → new password, all sessions revoked, 204                               |
| `GET /users`                                | Admin                | Paged list with search by name or email, filter by role and status                       |
| `POST /users`                               | Admin                | Full name + email + roles → person + invited user + invite email, 201                    |
| `PATCH /users/:id`                          | Admin                | Edit full name; edit login email only while the user is `invited` (fixes typos); audited |
| `PUT /users/:id/roles`                      | Admin                | Replace stored roles (M3-D13 guards), audited                                            |
| `POST /users/:id/deactivate` / `reactivate` | Admin                | Status change; deactivation revokes all sessions; audited                                |
| `POST /users/:id/invite`                    | Admin                | Resend the invite to an invited user                                                     |
| `GET /audit-logs`                           | Admin                | Filters: actor, entity, action, date range; cursor pagination, newest first              |
| `GET /audit-logs/export`                    | Admin                | Same filters, `text/csv` download (UTF-8 with BOM, so Excel opens accents correctly)    |

Audited actions in M3: `user.invite`, `user.update` (login email), `user.deactivate`,
`user.reactivate`, `role.grant`, `role.revoke`, `person.update` (full name). Login is not audited (system spec
§3.4 list).

## 6. New environment variables

Declared in `apps/api/src/config/env.ts`, documented in `deploy/staging.env.example` and
`.env.example`.

| Variable                 | Example                         | Rule                                                                  |
| ------------------------ | ------------------------------- | --------------------------------------------------------------------- |
| `APP_URL`                | `https://app-hml.mateusdev.io`  | Required in staging and production; defaults to `http://localhost:5173` in development and test. Origin check (M3-D4) and email links |
| `EMAIL_DRIVER`           | `resend`                        | `resend` or `log`; default `log`; `log` rejected in staging and production |
| `RESEND_API_KEY`         | —                               | Required when `EMAIL_DRIVER=resend`. Secret: never logged             |
| `EMAIL_FROM`             | `Escolinha JP <nao-responda@…>` | Required when `EMAIL_DRIVER=resend`                                   |
| `EMAIL_ALLOWLIST`        | `a@x.com,b@y.com`               | Used outside production only (M3-D12)                                 |
| `BOOTSTRAP_ADMIN_EMAIL`  | —                               | Optional (M3-D11)                                                     |
| `BOOTSTRAP_ADMIN_NAME`   | `Mateus Abreu`                  | Optional, default "Administrador"                                     |
| `TRUSTED_PROXY_CIDR`     | `172.18.0.0/16`                 | Required in staging and production (the `proxy` network's subnet); dev/test trust nothing (DEV-83) |

There is no safe default for staging: without `APP_URL` the origin check can't work, and `log`
would hide real emails. So the API (and the migrate/seed step, which loads the same config) refuses
to start in staging without them. **Mateus sets them on the VPS before promoting M3** (M3-12); the
promote comes after that step, never before.

## 7. Tasks, order and interfaces

Each task is one Linear issue, one branch (the issue ID), one PR into `dev`. IDs are in §9.

### Phase A — foundations (parallel-safe with each other)

**M3-0 · Trust `X-Forwarded-For` only from Caddy** (existing DEV-83). Rate limits (M3-D9) and
audit IPs depend on a real client IP. Produces: `request.ip` is the client's IP behind Caddy and
can't be spoofed by a header sent straight to the API.

**M3-1 · Identity schema and migration.** Drizzle tables per DBML v0.4 for `people`, `users`,
`user_roles`, `auth_sessions`, `user_tokens`, `audit_logs`, `email_outbox`; enums `role`,
`user_status`, `token_type`, `sex`, `email_status` (+ `suppressed`). Add `auth_sessions.last_used_at`
(for "Minha conta"). Trigger making `audit_logs` append-only (M3-D10). Update the DBML to match.
Schema-only PR, merged before any code that uses it. Produces: table exports in
`apps/api/src/db/schema/`.

**M3-2 · Permissions core.** In `packages/shared/src/permissions/`: types `StoredRole`,
`DerivedRole`, `Actor` (`{ userId, personId, roles: StoredRole[], derived: { athleteIds: string[];
guardianOfAthleteIds: string[] } }`), `can(actor, action, resource)`, the registry (M3-D14) and
the `users`, `roles`, `audit-logs` and `sessions` policies for M3. Unit tests: one row per role ×
action. Updates `permissions-rbac` (replaces its "first implemented in M3" note with the real paths
and a worked example) and `api-module-structure` (policy location). Produces: `can`, `Actor`,
`definePolicy`, exported from `@escolinha/shared`.

### Phase B — services (after M3-1; M3-5 also after M3-0 and M3-2)

**M3-3 · Audit helper.** `apps/api/src/modules/audit/audit.service.ts`:
`recordAudit(tx, { actor, action, entity, entityId, before?, after?, ip, sensitiveFields? })`
writes a diff; fields listed as sensitive appear by name only. Integration test: `UPDATE` and
`DELETE` on `audit_logs` fail. Produces: `recordAudit`.

**M3-4 · Email outbox.** `apps/api/src/modules/email/`: `queueEmail(tx, { to, template,
payload })`; a worker loop in the API process (every 5 s, `FOR UPDATE SKIP LOCKED`, up to 5
attempts with backoff); `resend` and `log` drivers; token removal after delivery and allowlist
(M3-D12); pt-BR templates `invite`
and `password_reset` (plain HTML + text, Escolinha JP name, link built by the worker from the payload token and `APP_URL` at send time). The worker
stops cleanly on app close (tests must not hang). Produces: `queueEmail`, template names.

**M3-5 · Sessions, login and the error shape.** Shared error schema (M3-D15) in
`apps/api/src/http/errors.ts`, plus `api-route-and-contract` updated with its path. Auth plugin:
reads the cookie, loads the session and user, sets `request.actor` (or none); a `requireSession`
hook → 401. Routes `login`, `logout`, `me`, `sessions` (list, revoke one, revoke others). Origin
check (M3-D4), rate limits (M3-D9), argon2id (M3-D5), sliding expiry (M3-D2), cookie (M3-D3).
Produces: `request.actor`, `requireSession`, `hashPassword` / `verifyPassword`,
`createSession(userId)` / `revokeUserSessions(userId, exceptSessionId?)`, the error schema.

### Phase C — flows

**M3-6 · Invite acceptance and password reset API.** Token service
(`createUserToken(tx, userId, type)` / `consumeUserToken(tx, token, type)`, M3-D6), routes
`invite/accept`, `password/forgot`, `password/reset` (M3-D7, M3-D8). Accepting an invite sets the
password, marks the user active and logs in. Reset revokes all sessions. Produces: the token
service.

**M3-7 · Users and roles API, and the first admin.** `users` module: the routes in §5 under
`/users` (including `PATCH /users/:id`), M3-D13 guards, audit entries, `GET /users` paging. `POST /users` reuses
`createUserToken` and `queueEmail`. Seed bootstrap (M3-D11), idempotent. Produces: users routes in
the generated client.

### Phase D — panel (contracts from M3-5/6/7 must be merged; can run parallel with M3-7 once M3-6 is merged)

**M3-8 · Panel auth.** Session query on `GET /auth/me`; route guard (no session → `/entrar`,
then back to the requested page); login wired to the API with pt-BR errors (wrong pair, too many
attempts); logout; `/convite` and `/redefinir-senha` (read the fragment, set password with
confirmation); `/esqueci-a-senha` (always the same success message); a global 401 handler that
sends to `/entrar`; nav items filtered by `can()`. Produces: `useCurrentActor()` hook, `RequireAuth`
route wrapper.

**M3-9 · Panel users admin and "Minha conta".** `/usuarios`: list with search and filters, invite
dialog (name, email, roles), edit name (and email while invited), edit roles, deactivate/reactivate with confirmation, resend invite,
status badges. `/minha-conta`: name, email, sessions with "Encerrar" and "Sair de todos os outros
dispositivos". Mobile-first (360 px), loading, empty and error states.

**M3-10 · Audit report.** API `GET /audit-logs` and `/export` (admin), plus `/auditoria` page:
filters, table with "Antes / Depois" per change, CSV download. Sensitive fields show
"(alterado)" with no values.

### Phase E — proof and rollout

**M3-11 · E2E: invite to first login.** Playwright (mobile viewport): an admin invites a user →
the test reads the invite token from `email_outbox` (driver `log`) → accept page sets a password →
the new user lands on home → `/usuarios` is not available to them. Plus: wrong password shows the
pt-BR error. Runs in CI.

**M3-12 · Staging configuration and first admin (Mateus).** Before promoting: add the §6
variables to `/opt/escolinha/staging/.env` on the VPS, with `EMAIL_ALLOWLIST` and
`BOOTSTRAP_ADMIN_EMAIL` set to Mateus's email; promote; confirm the invite email arrives; accept
it; log in on `app-hml`. Guide in `docs/operations/` written by the agent that does M3-7.

### Dependency map

| Task  | Blocked by          |
| ----- | ------------------- |
| M3-0  | —                   |
| M3-1  | —                   |
| M3-2  | —                   |
| M3-3  | M3-1                |
| M3-4  | M3-1                |
| M3-5  | M3-0, M3-1, M3-2    |
| M3-6  | M3-4, M3-5          |
| M3-7  | M3-3, M3-6          |
| M3-8  | M3-6                |
| M3-9  | M3-7, M3-8          |
| M3-10 | M3-3, M3-8          |
| M3-11 | M3-9                |
| M3-12 | M3-11               |

## 8. Execution and agents

- **Default: one session, native**, in phase order. Recommended session model: **Opus** (half
  the issues are security-sensitive). On another model, `task-intake` warns per issue and
  continues.
- **Optional parallel point:** after M3-6 merges, M3-7 (backend) and M3-8 (frontend) touch
  disjoint files. They may run at the same time with the `backend-implementer` and
  `frontend-implementer` subagents. Everything else runs in order.
- **Security issues** (label `security`): load `security-checklist` and run `securitymaxxing:diff`
  before opening the PR.
- **Milestone close:** one fresh review by the `reviewer` subagent on the strongest model over the
  whole M3 range, with `review-checklist` and the anti-goals in §2. Findings become issues; Mateus
  merges the fixes, then promotes.

## 9. Issues

This spec itself lands with **DEV-94**, which every Phase A issue waits for.

| Task  | Issue   | Model  | Labels             |
| ----- | ------- | ------ | ------------------ |
| M3-0  | DEV-83  | Sonnet | api, security      |
| M3-1  | DEV-95  | Sonnet | db, security       |
| M3-2  | DEV-96  | Opus   | api, security      |
| M3-3  | DEV-97  | Sonnet | api, security      |
| M3-4  | DEV-98  | Sonnet | api                |
| M3-5  | DEV-99  | Opus   | api, security      |
| M3-6  | DEV-100 | Opus   | api, security      |
| M3-7  | DEV-101 | Opus   | api, security      |
| M3-8  | DEV-102 | Sonnet | web                |
| M3-9  | DEV-103 | Sonnet | web                |
| M3-10 | DEV-104 | Sonnet | api, security      |
| M3-11 | DEV-105 | Sonnet | web                |
| M3-12 | DEV-106 | Haiku  | infra, needs-human |

## 10. Definition of done

- Every route in §5 has integration tests, including 401, 403/404 and "database unchanged" denied
  cases; the policies have matrix unit tests.
- No anti-goal in §2 is violated (the milestone review checks each).
- CI green; `pnpm api:check` clean; E2E M3-11 passes.
- On staging: Mateus received the bootstrap invite, set a password, logged in, invited a second
  (allowlisted) address, and saw both actions in "Auditoria".
- System spec §9 updated: M3 dates, and file uploads plus the context switcher listed under M4.

## 11. Left to the builder

Component layout and visual design within `brand-guidelines` and `web-feature-structure`; exact
pt-BR copy within `ui-language-ptbr`; table and index names not fixed by the DBML; how the worker
loop is scheduled inside the process; pagination page size (default 25).

---
name: security-checklist
description: Use when an issue is labelled security, before merge: authorization, input validation, data tiers, secrets and headers checklist, then run the security-diff skill.
---

# Security checklist

For issues labelled `security` ("Security level: sensitive"). The system holds minors' personal,
health and socioeconomic data under LGPD, so these checks are not optional. Go through the list
against your diff, then run the automated review in the last section.

Rules marked _(M3)_ describe code that first lands in M3 — Identity & Access. Until then they are
requirements from the system spec (§3.3, §3.4, §5.2, §7), and the M3 issue that implements each
one updates this skill with the real file paths.

## Authorization

- Every route is either explicitly public (`/api/health`, `/api/public/*`, enrollment submit) or
  checks permission in the **service layer** with `can(user, action, resource)` _(M3)_.
- Relationship rules are enforced on the server: an athlete acts on their own data, a guardian on
  linked athletes, a coach on groups and trainings they coach.
- Resource IDs from the request are never trusted: load the resource, then check the caller may
  act on _that_ resource (no IDOR).
- Locked fields (`cpf`, `birth_date`) are editable only by admin and management.
- Each protected route has a denied-access integration test. See `permissions-rbac`.

## Sensitive data tiers

- Socioeconomic data: never visible to coaches.
- Health data: only the athlete, linked guardians, the athlete's coaches, management, admin.
- Documents: only the athlete, linked guardians, management, admin.
- Response schemas are an allowlist: a field not in the Zod response schema never leaves the
  server. Don't reuse a full-record schema for a role that should see less.

## Input and queries

- Zod validates every param, query, body and header the code reads. Strings have max lengths.
- Database access goes through Drizzle with bound parameters. No string-built SQL.
- User text shown as HTML is escaped; Markdown is sanitized on render.
- Outbound URLs never come from user input.

## Sessions and credentials _(M3)_

- Session cookie: `httpOnly`, `Secure`, `SameSite=Strict`. Only a hash of the token is stored.
- Passwords: argon2id. Invite and reset tokens: random, single-use, expiring, stored hashed.
- Login, reset and enrollment endpoints are rate limited. The client IP comes from a trusted proxy
  only (DEV-83).
- Error messages don't reveal whether an email or CPF exists.

## Files _(M3)_

- Uploads go through the API: size limit, type allowlist, content sniffing, server-generated keys.
- A photo other people open is stored without metadata (no place, no camera); evidence is stored
  byte for byte. `imageHandling` in `files.rules.ts` says which, for every file kind (DEV-357).
- An image is decoded only by `processPrivateImage` and `processPublicImage`: one at a time, in a
  process of its own, under a pixel limit measured for the API container (DEV-359). Never call them
  or wait for them inside a transaction. Check permission and state before, and **again inside the
  transaction that stores the result** (`prepareUpload`, then `reloadActor` and `storePrepared`).
- Downloads are streamed through the API after a permission check (M4-D4); no signed or public URL
  is ever issued. The files bucket is private.

## Logs and audit

- No passwords, tokens, cookies, CPF, health or socioeconomic values in logs.
- Audit entries for sensitive fields record "fields changed" without values _(M3)_.
- `audit_logs` is append-only _(M3)_.

## Secrets and configuration

- Secrets only in environment variables and GitHub secrets. Nothing in the repo, tests or fixtures.
- New variables are added to `.env.example` (no real value) and validated in
  `apps/api/src/config/env.ts`.
- Security headers (CSP, HSTS) stay in place: `@fastify/helmet` in the API, Caddy for the apps.
- Staging uses synthetic data only. Outside production, email goes only to the allowlist.

## Then run the automated review

Run the `security-diff` skill on the branch. Fix every confirmed finding or record why it doesn't
apply. Put the result in the PR under "How to test" (one line: findings fixed, or none).

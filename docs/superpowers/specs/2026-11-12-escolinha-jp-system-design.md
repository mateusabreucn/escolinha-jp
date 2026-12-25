# Escolinha JP — System Design (high-level spec)

> **Status:** draft for review · **Date:** 2026-11-12 · **Owner:** Mateus (developer) · **Tech lead:** Claude
> **Supersedes:** "Requisitos e Arquitetura v1.2" where they differ. Client decisions remain in `decisoes-reuniao-2026-11` (meeting notes).
> **Data model:** `docs/database/schema.dbml` (v0.10).
> **Milestone specs:** one per milestone in `docs/superpowers/specs/`, written before that milestone starts.

Sections marked **[PROVISIONAL]** are agreed for now but expected to be revisited before or during their milestone.

---

## 1. Purpose and success criteria

Escolinha JP is a social track-and-field foundation in Rio Verde-GO serving children, teenagers and adults. We deliver:

1. A **public homepage** (`escolinhajp.com.br`).
2. An **internal system** ("Hub Institucional", `app.escolinhajp.com.br`) for management, coaches, athletes and guardians.

**Success means:**

- 100% of the functional requirements in section 4 are delivered, in production, by **2026-12-20** (feature freeze **2026-12-16**).
- Every protected API route has an automated denied-access test.
- The two critical flows have E2E tests and pass in CI.
- Backups run daily and a restore has been tested before real data is loaded.
- The client has tested every milestone on staging (homologação).

## 2. Constraints

| Constraint | Detail |
|---|---|
| Team | Mateus is the only developer. Code is AI-generated; Mateus specifies, reviews, approves and deploys. Claude acts as tech lead (plans, specs, Linear). |
| Time | Weekdays 19:00–21:30 (2.5 h), Saturdays 08:00–12:30 and 14:00–19:00 (9.5 h). About 124 h of human time until 2026-12-19. |
| Language | Code, docs, commits, skills and agents in **English**. Everything the end user sees is in **Brazilian Portuguese**. |
| Infra | One VPS (Hostinger KVM 2, 2 vCPU, 8 GB RAM), shared with Mateus's personal projects, isolated by containers. |
| Volume | Hundreds of athletes. No distributed cache, no external queue. |
| Legal | LGPD, with minors' data, health data and socioeconomic data. Data retained indefinitely (client decision, stated in the privacy terms). |

## 3. Users and access model

### 3.1 People, users and athletes

One human is **one row in `people`** (name, CPF, birth date, sex, phone, address).

| Concept | Table | Rule |
|---|---|---|
| Person | `people` | Identity data. CPF unique; required for athletes and guardians. |
| Login | `users` | Optional, one per person. Email unique. Password argon2id. |
| Athlete | `athletes` | Athletic data for a person (level, health, sizes, consent). |
| Guardian | `athlete_guardians` | Links an athlete to a guardian **person**. Several per athlete, one primary. |
| Coach | `coaches` | Coach profile for a user. |

Examples:
- A mother who is also an athlete is one person with an athlete record and guardian links. She has **one login** and a context switcher ("Minha área / Área da Maria").
- A minor **may** have their own login (if they have an email) **and** is also managed by every linked guardian.

### 3.2 Roles

- **Stored roles** (`user_roles`): `admin`, `management`, `coach`. A user can hold several.
- **Derived roles**: `athlete` (the user's person has an athlete record) and `guardian` (the person has guardian links). Never assigned by hand.

| Role | Can |
|---|---|
| Admin | Everything, including users, roles, system settings and the audit report. |
| Management | Enrollments, athletes, documents, events, inventory, feed, site content, settings, socioeconomic data. |
| Coach | Groups, trainings, roll call, feedback replies, feed posts to their own groups and athletes, event convocations, event roll calls, competition results. |
| Athlete | Own data, own trainings and feedback, events (join open events, RSVP), own competition results and personal marks, documents, justifications, feed (like, comment, vote). |
| Guardian | Same as the athlete, for each linked athlete. |

### 3.3 Permissions (RBAC + relationship rules)

- One policy function, `can(user, action, resource)`, in `packages/shared`.
- **Matrix:** role × resource × action.
- **Relationship rules:** an athlete acts on themselves; a guardian on linked athletes; a coach on trainings, assignments and sessions they own or coach; management and admin on everything in their scope.
- **The API is the authority** on every route. The front end only hides UI.
- Each module owns its policy file; a registry discovers them (avoids a single shared file that every agent edits).
- **Locked fields:** once registered, `cpf` and `birth_date` (drives the category) are editable only by admin and management.
- **Sensitive data tiers:**

| Data | Who sees | Who edits |
|---|---|---|
| Socioeconomic | The athlete, linked guardians, management, admin. Never coaches. | The athlete, linked guardians, management, admin |
| Health (blood type, allergies, medical notes) | The athlete, linked guardians, coaches of the athlete's groups/trainings, management, admin | The athlete, linked guardians, management, admin |
| Documents | The athlete, linked guardians, management, admin | Upload: athlete, guardians, management. Review: management, admin |

### 3.4 Audit

- A service-layer helper writes `audit_logs` for: athlete and person data, guardian links, documents, roles and permissions, attendance edits, enrollment decisions, deleted chat messages.
- Each entry: actor user, action, entity, entity id, before/after diff, IP, timestamp.
- **Sensitive fields** (health, socioeconomic) are logged as "fields changed" **without values**.
- The table is **append-only**: the application's database role has no `UPDATE` or `DELETE` on it.
- **"Relatório de auditoria"** page: admin only, filters (user, entity, action, date range), CSV export.

## 4. Functional scope

### 4.1 Access
Login (email and password), invite by email, password reset (single-use expiring tokens), roles, context switcher, sessions with revocation, rate limiting, audit report.

### 4.2 Enrollment
- Public form at an undisclosed URL (management shares it). No link generation by the system.
- Every enrollment enters an approval queue (`pending → in_review → approved | rejected`). No vacancy limit or waiting list.
- Current students enroll through the same form the first time.
- On approval, one transaction creates the person, the athlete and guardian links, **matching existing people by CPF** first (no duplicates). Invites are sent to guardians, to adult athletes, and to minors who gave their own email.
- Anti-spam: rate limit on the endpoint; captcha decided during M4.

### 4.3 Athletes
Full profile (personal, health, sizes, school, image consent), several modalities (with history), one technical level (with history), category **computed** from birth year (CBAt rule, never stored), guardians, socioeconomic data, history tab (from the audit log).

### 4.4 Documents
"Digital folder" per athlete. Document types configured with a requirement (`enrollment`, `competition`, `optional`), minors-only flag and validity. Management approves or requests resubmission. Resubmission creates a **new version**; nothing is deleted.

### 4.5 Groups and trainings [PROVISIONAL]
- A **group** is a roster managed by coaches (`group_members` with join and leave dates). Recommended level, modalities and category are **hints**; coaches can add anyone. A "suggest members" helper lists matching athletes not yet in the group.
- A group can have several coaches (lead or assistant).
- A **training** is content: prescribed (blocks → items) or a PDF.
- A **training assignment** says who and when: a group **or** a single athlete, with date, start/end time and location. One training can have many assignments (Group X Monday, Group C Wednesday).
- **Exclusions:** an athlete can be excluded from a group's assignment.
- **Customize for one athlete:** clones the training, assigns the clone to that athlete, and excludes them from the group assignment.
- **Duplicate** copies a training for reuse (e.g., next week).
- **Who sees what:** an athlete sees every assignment that reaches them (via their groups on that date, minus exclusions, plus individual assignments), in a weekly view.
- **Feedback:** one per athlete per assignment (completed, effort 1–10, mood, pain, comment). Items flagged `records_result` collect one result per repetition.
- **Who edits:** any coach creates trainings; a coach edits only their own; management edits any.
- **Training comments:** staff, the athlete's coaches and the family reply under an answer (M5). The same comments appear in the athlete's conversation (§4.13).

### 4.6 Attendance
Detailed rules and the decisions taken in M6 (M6-D1 to M6-D25): [`2026-12-04-m6-attendance-design.md`](2026-12-04-m6-attendance-design.md).

- Each training assignment is a **session**. An event counts only when marked "Conta na frequência" (unchecked by default, changeable until the event's last day); it has one session per event day. An unchecked or cancelled event's sessions count for nobody (M7-D32 to D35).
- When roll call opens, the expected list is computed once and **frozen** (group roster on that date minus exclusions, with the adjustments of M6-D5; or the individual athlete; plus athletes who already answered even if they left the group). For an event: the RSVP "yes" of an open event, or the convoked athletes minus those who answered "no" for an exclusive event (M7-D33).
- Statuses: `present`, `absent`, `excused`; empty means not taken. "Mark all present" on mobile.
- Who marks: management, admin, the group's current coaches for a group assignment, and the creator and every coach of the athlete for an individual one (M6-D3). Later edits are allowed until the month closes, and audited (M6-D10).
- **Daily frequency (derived):** only a session whose roll call was taken counts, that is, at least one record of that session is marked `present` or `absent`; without such a mark it counts for nobody, `excused` records included. A day is expected if the athlete has at least one session that day that counts; present if present in at least one; excused if none is present and every one is excused; otherwise absent. A record counts with its effective status (M6-D15). One with none is ignored until the month's deadline (the end of day 5 of the next month); from then on it counts as `absent`. The report flags records with no effective status as incomplete while the month is open or reopened (M6-D17 has the full rule).
- **Monthly %** = present days ÷ (expected days − excused days).
- **Justification:** the athlete, a guardian, a coach of the athlete, management or admin submits it for a day or a period, with an optional attachment. It is allowed only for dates in an open month (M6-D11). A coach of the athlete, management or admin accepts or refuses it, and every step is audited (M6-D14). An accepted justification counts its days as excused, in the roll calls that count. Excused does not count as an absence.
- **Monthly email** (day 6 of each month, 07:00 Rio Verde time): one email for the month just closed, to the management notice email set in Configurações (§4.11). It lists the athletes below the threshold (default 60%, with at least N expected days, default 3) first (M6-D21). There is no weekly email.

### 4.7 Calendar and competitions
- **Events of every type, open or exclusive** (M7-D2, D4): external competition, foundation event, meeting, uniform delivery, social, other.
- **Convocation:** coaches and management convoke groups and/or athletes; athletes or guardians join open events; RSVP is given by the athlete or guardian, the last answer wins. Each participation is an `event_participation`.
- Checklist on the event date: RSVP, competition documents, travel authorization status.
- **Travel authorization:** for minors, kept in its own table. The event can require it and provide a template; athlete or guardian uploads the signed term; management approves or requests resubmission.
- **Results:** with CBAt per-phase data and derived medals, per participation and discipline.
- **Personal marks and records:** from competition results, training repetitions linked to a discipline, and marks the athlete adds. A competition-only filter, a fastest-speed card, highlights, charts per discipline and no ranking (M7-D15 to D29).
- Agenda for athletes and guardians; notices in the panel, no email; a Google Calendar button and an ICS feed of open events.

### 4.8 Feed
- Management and coaches publish: notice, news, achievement, poll. A coach publishes only to groups they coach and athletes they coach today; they never publish publicly (M8-D3, D7). Management and admin pin at most **three** posts at once; coaches never pin (M8-D4).
- Targets: everyone, a role, groups, or individual athletes. Guardians see posts aimed at their linked athletes. One audience function (`postReaches`) decides who reaches a post on every route (M8-D8, D26).
- Mark important; management and admin set **public** only on notice, news or achievement posts whose sole target is everyone, with no per-post image authorization (enrollment contract covers image use; M8-D7). M8 builds the flag and parser; M9 copies images to the public bucket and renders posts on the site.
- Everyone who reaches a post likes and comments. Comments follow M8-D10 (plain text; authors edit and delete their own; management and admin delete any but edit only their own; no staff-reply lock). Every edit and deletion keeps the earlier text in the audit log.
- Polls: 2–10 options, single or multiple choice, optional closing date, one vote set per user; options lock after the first vote (M8-D11).
- Text: a limited Markdown subset parsed to a small tree in `packages/shared`, rendered as React elements without raw HTML (M8-D5).
- A per-user **seen** mark on the Mural drives "Novo" labels and the nav badge; no read receipts (M8-D12, D22).

### 4.9 Inventory and uniforms
- Items → size variants → quantity. The **minimum** is per variant, not per item (M8-D16). Quantity changes **only** through append-only stock movements (`in`, `out`, `return`, `adjustment`) in one transaction that cannot go below zero; a database check is the last guard (M8-D17, D27).
- Low-stock list when an active variant's quantity is below its minimum (M8-D19).
- Uniforms are **loans only**: delivery writes an `out` movement and a loan; return may be partial and writes a `return` movement; a loss is recorded without moving stock (M8-D18). No due date (client undecided).
- Management and admin see every inventory route. The athlete and linked guardians read only that athlete's open and closed loans (M8-D20).

### 4.10 Public site
One page (home, about, modalities, contact) plus news (public posts), upcoming events (open events only, as marked for the website), legal pages (privacy policy, terms) and the sitemap (M9, 2026-12-11). The races and the partners, managed in the panel, replace the banners and quick links; the quick links idea is dropped. Footer and contact data from foundation settings. Next.js with ISR and **on-demand revalidation** triggered by the API. SEO metadata, sitemap, Open Graph.

### 4.11 Settings
No separate module. The "Configurações" screen links to catalogs owned by each module: categories, technical levels, modalities and disciplines, document types, locations, inventory categories, foundation data, attendance threshold and the management notice email (recipient of the monthly attendance email, §4.6). Management and admin edit. Competições (M7) adds the CBAt club code, the acronym and the default travel template; the discipline catalogue is seeded from CBAt Norma 12 with stable codes. **Inventory categories** are the catalog of M8-D22 (seeded defaults, same lifecycle as the other catalogs). Items in use are deactivated, never deleted. Defaults are seeded. Editing category age ranges asks for confirmation (it changes every athlete's computed category).

### 4.12 Out of scope
- **Never:** native app (the panel is a PWA), payments and fees, enrollment link generation.
- **Not in this delivery:** push and WhatsApp notifications, read receipts on posts and messages, and what §4.13 leaves out of the chat.

### 4.13 Chat
Decided on 2026-12-24 (DEV-351), added to the first delivery.

1. **One conversation per athlete, owned by the athlete.** No private one-to-one chats: the athlete, the linked guardians, the athlete's current coaches, management and admin all see the same messages. A coach who stops coaching the athlete loses it at once.
2. **Nothing is copied.** The timeline merges free messages, trainings assigned, answers sent and training comments, each read from its own table and filtered by its own policy. Only free messages have a new table. Replying to an answer writes a training comment.
3. **Who writes** follows the training comments: staff, the athlete's current coaches and the athlete. A guardian writes only while the athlete has no active login, and always reads. The author, management and admin delete a message (soft delete; the text stays only in the audit log).
4. **Polling, not WebSocket.** The panel asks for what is newer than its cursor.
5. **Not included:** attachments, push notifications, groups, editing a message, typing indicators and "seen by".

An answer appears only as done or not done, the effort and a reference that opens it: pain, its location and free text never enter the conversation or its previews. Unread counts cover messages and training comments by others; a training comment read here is read in "Minha semana" too, and the reverse.

## 5. Architecture

### 5.1 Repository (pnpm monorepo + Turborepo)

```
apps/api/                Fastify + Drizzle, one folder per domain module
apps/web/                Panel: React + Vite, PWA, static build
apps/site/               Homepage: Next.js
packages/shared/         Zod schemas, permission matrix, pure rules (category, mark parsing, attendance %)
packages/api-client/     GENERATED from openapi.json (never edited by hand)
packages/design-tokens/  Theme tokens (CSS variables) shared by web and site
deploy/                  Compose files, Caddy snippets, deploy and backup scripts
docs/adr/                Architecture decisions, one per file
docs/database/           DBML (design reference)
docs/superpowers/specs/  Specs (system + one per milestone)
docs/superpowers/plans/  Implementation plans
.agents/                 Project skills and subagents (source); symlinked into tool-specific folders
AGENTS.md                Single source of agent rules (short); CLAUDE.md points to it
```

### 5.2 Runtime

```
Browser
 ├── escolinhajp.com.br       → site container (Next.js)
 └── app.escolinhajp.com.br   → web container (static panel)
        └── /api               → api container (Fastify) → PostgreSQL (private network)
                                                          → Cloudflare R2 (files)
                                                          → Resend (email)
Shared Caddy (only process on 80/443) routes by host.
```

- Panel and API share an origin: session cookie `httpOnly`, `Secure`, `SameSite=Strict`; no CORS.
- The site reads `/api/public/*` (read-only) server-side; the API calls the site's revalidation endpoint when public content changes.
- API modules: routes, service, repository and tests together. Permission checks in the service layer.
- **Files:** uploads go through the API (size limit, type allowlist, content sniffing, server-generated keys) into a private R2 bucket. Downloads are streamed through the API after a permission check, with no signed or public URL (M4-D4). Only site images live in the public bucket, served through `GET /api/public/media/:id`, not by a bucket domain (M9). Images of posts, athlete and account photos and justification attachments are stored re-encoded, without metadata such as the place where the photo was taken; enrollment documents, digital folder documents and signed travel authorizations are evidence and keep the received bytes (DEV-357).
- **Background jobs:** a single-instance scheduler (`node-cron`) inside the API process sends the monthly attendance email on day 6 (M6-D21, M6-D22); an outbox loop sends queued emails with retries (`email_outbox`, `FOR UPDATE SKIP LOCKED`).
- Outside production, email is only sent to an allowlist of test addresses.

### 5.3 API contract (contract-first, OpenAPI)

1. Routes are declared with Zod schemas (`fastify-type-provider-zod`).
2. `pnpm api:spec` writes `packages/api-client/openapi.json` (committed).
3. `pnpm api:client` generates a typed client and TanStack Query hooks (`@hey-api/openapi-ts`).
4. CI regenerates both and **fails on any difference**.
5. Response schemas act as an allowlist: fields not in the schema never leave the server.

Parallel flow: the backend agent lands route stubs + schemas first; the frontend agent builds against the generated client (MSW mocks fed by the spec) while the backend implements.

### 5.4 Stack

| Layer | Choice |
|---|---|
| Language / runtime | TypeScript (strict) on Node.js 24 LTS |
| API | Fastify 5, Zod, Drizzle ORM, postgres.js, pino |
| Database | PostgreSQL 18 |
| Panel | React, Vite, React Router, TanStack Query, Tailwind CSS v4, shadcn/ui (Radix), react-hook-form, vite-plugin-pwa |
| Site | Next.js (App Router), Tailwind CSS v4 |
| Client generation | @hey-api/openapi-ts |
| Tests | Vitest, Testcontainers (Postgres), MSW, Playwright |
| Quality | ESLint (flat config) + typescript-eslint, Prettier, Conventional Commits (commitlint + lefthook) |
| Security in CI | gitleaks, `pnpm audit` (high and above), Dependabot alerts |
| Infra | Docker Compose, Caddy, GitHub Actions, GHCR images |
| Services | Cloudflare (DNS, R2), Resend |

Exact versions are pinned by the lockfile in M1.

## 6. Environments, branches and deployment

| Environment | Where | Data | Deployed from |
|---|---|---|---|
| Dev | Local containers | Seeded, disposable | — |
| Staging (homologação) | VPS, `hml.mateusdev.io` and `app-hml.mateusdev.io` | **Synthetic only** | `staging` branch |
| Production | VPS, `escolinhajp.com.br` and `app.escolinhajp.com.br` | Real | `prod` branch |

Each environment has its own database, credentials and buckets. API integration tests use their own disposable Postgres.

**Staging domain:** `mateusdev.io` (owned by Mateus). Hostnames use one level (`app-hml.`) so they stay compatible with Cloudflare's free certificate if proxying is enabled later. M1 uses DNS-only records so Caddy obtains certificates directly.

**Branches:**
- `dev` is the default branch. All PRs merge here. CI only; no deployment.
- `staging` is advanced **fast-forward only** from `dev` by a "promote" workflow, when Mateus decides (typically at a milestone's end). Push to `staging` deploys to staging.
- `prod` is advanced fast-forward only from `staging` after the client tests. Push to `prod` runs a backup, then deploys to production.
- No direct commits to `staging` or `prod`. Hotfixes go to `dev` and are promoted.

**Deploy:** CI builds images (tagged by commit SHA) and pushes to GHCR, then connects over SSH as a dedicated `deploy` user whose key can only run one script (`authorized_keys` forced command). The script pulls images, runs migrations, restarts the stack and checks health. The `deploy` user has no general `sudo` or Docker group membership; a single `sudoers` rule allows that one script.

**Capacity:** every container has memory and CPU limits so no project can starve the others. Re-evaluate a separate production VPS before real data is loaded (M10).

**Backups:** daily encrypted `pg_dump` (age) to a separate R2 bucket; retention 7 daily, 4 weekly, 12 monthly via prefix lifecycle rules; weekly VPS snapshot; documented restore, tested in M1 (staging) and M10 (production).

**Observability:** structured logs (pino) with rotation, `/api/health`, Docker healthchecks, external uptime monitor.

## 7. Non-functional requirements

- **LGPD:** image consent per athlete; health and socioeconomic data restricted (3.3); audit; privacy terms reviewed by the client; indefinite retention stated in the terms.
- **Security:** sessions as in 5.2, hashed session tokens in the database, expiry and revocation; argon2id; Zod on every input; parameterized queries only; upload checks; rate limits on login, reset and enrollment; CSP, HSTS and related headers; secrets only in environment variables; `securitymaxxing:diff` on sensitive PRs and `securitymaxxing:ship-check` before go-live.
- **Mobile-first:** designed at 360 px first; touch targets ≥ 44 px; roll call and feedback optimized for one-hand use; Playwright runs a mobile viewport by default.
- **Accessibility:** WCAG 2.1 AA as the target for the panel's core flows.
- **Maintainability:** catalogs editable without code (4.11).

## 8. Development process

### 8.1 Spec-driven and test-driven

1. **Milestone spec** (Claude writes, Mateus approves **once per milestone**).
2. **Plan** (`superpowers:writing-plans`) → **Linear issues**.
3. Per issue: tests written first from the acceptance criteria (red), implementation (green), refactor.
4. PR → CI green → review → merge to `dev`.
5. Milestone end: promote to staging, demo, client tests.

### 8.2 Linear issue = work order

Every issue starts with:

- **Recommended model** and why (strongest model for permissions, security and complex domain logic; standard model for CRUD slices and UI; light model for mechanical work).
- **Parallel-safe:** yes/no. **Blocked by:** issue IDs.
- **Spec reference.**
- **Acceptance criteria** and **test plan**.
- **Skills to load** (explicit list).
- **Files/modules touched.**
- **Security level:** normal or sensitive (sensitive triggers the security review).

The agent's first step (`task-intake` skill) is to read the whole issue, confirm its model fits the recommendation (otherwise stop and tell Mateus), and load only the listed skills.

### 8.3 Parallel agents

- Any number of agents may run in parallel, but **never on the same issue or the same files**. Claude checks file overlap when planning.
- **Ownership:** the backend agent owns the schema, migrations, `packages/shared` and the API contract. The frontend agent edits only `apps/web`, `apps/site` and `packages/design-tokens`, and never touches the schema.
- **One schema change at a time.** Schema changes land in their own small PR, merged first.
- Generated files are never merged by hand: rebase, regenerate, commit.
- Merges are one at a time; the next PR rebases on `dev` and reruns CI.
- Practical limit: Mateus's review capacity (about 2–3 PRs per weekday evening).

### 8.4 Reviews

- One fresh review per milestone: the `reviewer` subagent, on the strongest model, checks the whole milestone range before promotion. A single PR is reviewed the same way when Mateus asks.
- `securitymaxxing:diff` runs only on issues labelled `security`.
- PRs are small, one per Linear issue, always into `dev`. The branch name is exactly the issue ID (`DEV-90`).
- No AI attribution in commits or PRs.

### 8.5 Agents and skills (built in M2)

- `AGENTS.md`: short rules and an index. `CLAUDE.md` points to it.
- Skills live in `.agents/skills/`, symlinked to `.claude/skills/` and to other tools' paths. They build on the Superpowers skills and on installed skills (`design-taste-frontend`, `responsive-design`, `securitymaxxing`).
- Skills: `task-intake`, `commit-and-pr`, `api-route-and-contract`, `api-module-structure`, `web-feature-structure` (mobile-first), `permissions-rbac`, `testing-conventions`, `ui-language-ptbr`, `brand-guidelines`, `review-checklist`, `security-checklist`.
- `pnpm agents:check` (in CI) keeps `.agents/`, the `.claude/` symlinks and the `AGENTS.md` index consistent.
- Subagents: read-only `reviewer`; `backend-implementer` and `frontend-implementer`, scoped to their folders, used only for parallel runs.
- A skill router is deferred until usage shows a need.

### 8.6 Testing

- **Unit (Vitest):** category calculation, mark parsing and normalization, attendance computations, permission matrix.
- **API integration (Vitest + Testcontainers):** every route against a real Postgres, including a denied-access test for every protected route.
- **E2E (Playwright, mobile viewport):** (1) enrollment → approval → first login; (2) coach creates a training → roll call → athlete sends feedback.
- **CI gates:** lint, typecheck, unit, integration, E2E, OpenAPI sync check, gitleaks, `pnpm audit`.

## 9. Milestones and schedule

Each milestone is a Linear project milestone made of vertical slices (API + panel + tests together).

| # | Milestone | Dates | Human hours | Contents |
|---|---|---|---|---|
| M1 | Foundation | Thu 11-12 – Fri 11-13 | 5 (shared with M2) | Accounts and services, monorepo, tooling, CI/CD, staging deploy, design system v0, backups |
| M2 | Agents & Branding | Mon 11-16 – Tue 11-17 | 5 | `AGENTS.md`, `CLAUDE.md`, skills, subagents, Linear issue template, Branding v1 (palette, icons, logo on panel and site) |
| M3 | Identity & Access | Sat 11-14 | 9.5 | People, users, login, invite, reset, sessions, roles, RBAC, audit + report, email outbox |
| M4 | Enrollment & Athletes | Sun 11-15 – Fri 11-20 | 12.5 | Catalogs (categories, levels, modalities, document types), public form, approval queue, athlete profile, guardians, socioeconomic, documents, file uploads, context switcher |
| M5 | Groups & Trainings | Sat 11-21 – Fri 11-27 | 22 | Groups, rosters, trainings, assignments, exclusions, feedback with partials |
| M6 | Attendance | Sat 11-28 – Fri 12-04 | 22 (shared with M7) | Sessions, roll call, justification, daily/monthly frequency, report, monthly email. Spec: [`2026-12-04-m6-attendance-design.md`](2026-12-04-m6-attendance-design.md) |
| M7 | Calendar & Competitions | Sat 11-28 – Fri 12-04 | (above) | Events, convocations, RSVP, results, personal records, travel authorization, agenda |
| M8 | Community & Inventory | Sat 12-05 – Fri 12-11 | 22 (shared with M9) | Feed, polls, inventory, uniform loans |
| M9 | Public Site | Sat 12-05 – Fri 12-11 | (above) | Homepage, branding, news, events, banners, quick links, SEO, legal pages |
| M10 | Hardening & Delivery | Sat 12-12 – Sat 12-19 | 31.5 | Spillover (until freeze 12-16), security and LGPD review, production setup, data load, restore drill, manuals, final report, training |

Overflow rule: Sunday absorbs a missed Saturday target; the next milestone starts after it. **Critical path:** M1 → M3 → M4 → M5 → M6.

**Branding v3** (D24) replaces v1: the client's original emblem, unchanged, as vector SVGs from their CorelDRAW masters, with the client's colours (Azul JP `#004FA6`, Amarelo JP `#FFCC00`, Índigo JP `#1E083F`). Rules live in the `brand-guidelines` skill.

## 10. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| No schedule slack; M3 in one day; M6+M7 in one week | Delivery slips | Specs and plans ready before each slot; parallel agents; Sunday overflow; Dec 12–16 buffer |
| Client dependencies (logo, domain transfer, document list, prefecture model) | M9 and go-live blocked | Placeholders and configurable catalogs; Hostinger domain as fallback; chase pending items weekly |
| Groups/attendance model not confirmed by client | Rework in M5–M6 | Marked provisional; validate with the client before M5 starts |
| Review volume for one person | Defects reach staging | Per-milestone approval, small PRs, CI gates, reviewer subagent |
| Shared VPS (blast radius, capacity) | Outage affects the client | Container limits, isolated networks, backups, re-evaluate before real data |

## 11. Open items

**Client:** document list (enrollment × competition); logo in vector; prefecture socioeconomic model; validation of groups/attendance model; travel authorization template (a draft exists; the client must review it); domain transfer; uniform return deadline (if any).

**During implementation:** captcha on enrollment (M4); whether stock movement reasons and guardian relationships become editable (default: fixed enums); event types stay a fixed enum, now with `social`.

## 12. Decision log (brainstorming, 2026-11-12)

| # | Decision |
|---|---|
| D1 | Superpowers workflow; project skills layered on top. Specs in `docs/superpowers/specs/`. |
| D2 | Claude is the tech lead and owns the plan and Linear. |
| D3 | Milestones by deliverable (vertical slices), never by layer. M1 Foundation and M2 Agents are separate. |
| D4 | Deadline is hard; all requirements delivered. |
| D5 | Approval per milestone, not per task. |
| D6 | API contract via Fastify + Zod → OpenAPI → generated client. |
| D7 | Next.js for the site, Vite for the panel, in one monorepo; one container per app. |
| D8 | `people` table; one login per person; context switcher; minors may log in and are also managed by guardians; several guardians, all with full access. |
| D9 | Stored roles admin/management/coach; athlete and guardian derived. |
| D10 | CPF unique and required for athletes; CPF and birth date locked after registration. |
| D11 | Audit append-only, sensitive values redacted; admin-only audit report with export. |
| D12 | Enum values in English with Portuguese labels in the UI. |
| D13 | Audiences removed; groups are manual rosters with recommendations; trainings attach to groups or athletes via assignments [provisional]. |
| D14 | Attendance per athlete per session; daily frequency derived [provisional]. |
| D15 | Personal records per athlete and discipline from competition results, training repetitions linked to a discipline and athlete-entered marks; disciplines define measurement, direction, kind and spec; no ranking (M7-D23, D27). |
| D16 | Cron triggers jobs; outbox only for email delivery and retries. |
| D17 | Branches `dev` → `staging` → `prod`, fast-forward promotions. |
| D18 | Parallel agents allowed on disjoint files; backend owns schema and contract. |
| D19 | Design system v0 in M1; branding applied when the logo arrives. |
| D20 | Dedicated restricted `deploy` user; per-container resource limits. |
| D21 | Daily encrypted backups from M1. |
| D22 | `post_views` dropped. |
| D23 | Branding v1 from the client's raster logos in M2; vectors swapped in with `pnpm brand:assets` when the PDF arrives. Superseded by D24. |
| D24 | Branding v3: the client keeps the original emblem (it is on the uniforms), never redrawn. Client colours as tokens (Azul JP `#004FA6`, Amarelo JP `#FFCC00`, Índigo JP `#1E083F`); every icon generated from the original shield. |
| D25 | File uploads and the context switcher moved from M3 to M4 (2026-11-24, decision M3-D1 in the M3 spec); scope unchanged. |
| D26 | Posts reach people through one audience function, never through role checks in routes (M8-D8). |
| D27 | Stock quantity changes only through a movement, in one statement that cannot go below zero (M8-D17). |

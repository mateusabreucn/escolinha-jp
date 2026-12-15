# M10: Hardening and delivery

> **Status:** approved by Mateus on 2026-12-14 (order of the phases), details below for his review.
> **Builds on:** M1 to M9 (all delivered; M9 verified on staging on 2026-12-14).
> **Replaces:** the M10 row of the system spec (§9), which listed the same work in a different order.

## 1. Goal

Deliver the system to the client: leftovers of the earlier milestones closed, the panel rebranded
the way Mateus wants, manuals and the development report written, the client's hands-on test done
and the system running on the client's domains.

## 2. Phases, in this order

| Phase | What happens | Who leads | Ends when |
| --- | --- | --- | --- |
| A. Leftovers | The issues already in the M10 backlog (section 4): problems found in M3 to M8 reviews and small gaps. | Orchestrator, reviews by the Tech Lead | Every issue of section 4 is Done or moved to phase B by Mateus. |
| B. Rebranding and refinement | Mateus redesigns the panel UI and tests it part by part, asking the AI for each change. | Mateus | Mateus says the panel is done. |
| C. Cleanup, manuals, report | Remove useless Markdown files, write user and operations manuals, write the development report. | Tech Lead and Orchestrator | The three deliverables are merged and Mateus approves them. |
| D. Security and legal | Security ship-check, deploy hardening (DEV-82), lawyer review of the legal texts. | Tech Lead, Mateus, the lawyer | No blocker open; the lawyer's changes are in the texts. |
| E. Hands-on test | Mateus and the client try the system on staging; adjustments follow. | Mateus | The client approves. |
| F. Cutover | Production environment, data load, restore drill, domain switch, training. | Tech Lead guides, Mateus runs | The client's domains serve the system and a restore was tested on production. |

Dates stay as in Linear. Mateus decided on 2026-12-07 to deliver the full scope even past a date.

## 3. Phase B rules (Mateus, 2026-12-14)

- No planning file and no Linear issue for the rebranding. Mateus describes one part at a time and
  the AI does it.
- Work still goes through pull requests into `dev` and every CI job must pass.
- Branch names for this phase are `rebrand/<short-topic>` (the usual rule "branch = issue ID" has
  no issue to name). PR title: `[rebrand] <what changed>`. The agent rules in `AGENTS.md` get this
  exception when phase B starts.
- The Tech Lead reviews a PR of this phase only when Mateus asks. A PR that touches screens behind
  permissions should at least go through the `reviewer` agent.
- What must not break: permissions, tests, 360 px layout, 44 px touch targets, pt-BR text and the
  contrast rules of `brand-guidelines` (updated by Mateus if the palette changes).
- Anything in section 4 that is only about looks moves to this phase (see the notes there).

## 4. Phase A queue

Two lanes run together: one backend and one frontend issue at a time. Order inside each lane:

**Backend lane**

1. DEV-248: keep invitation e-mails inside the daily sending quota (needed for the data load).
2. DEV-317: audit edits to a training answer (follow-up of decision D1).
3. DEV-183: M5 leftovers (copy and delete races, audit of unlinked copies, unused column).
4. DEV-202: make a lost monthly attendance e-mail visible, two scheduler tests.
5. DEV-180: one Rio Verde date helper in shared and the API (alone: touches imports).
6. DEV-201: move justification limits to shared (alone: shared, API and panel).
7. DEV-178: news badges outside the current week (window: last 14 days and next 7).

**Frontend lane**

1. DEV-200: precache panel images and fonts for offline use.
2. DEV-207: three gaps of the offline session screens.
3. DEV-203: tests for five frequency rules.
4. DEV-214: attendance polish (old roll calls on the phone; security-labelled, run `security-diff`).
5. DEV-177: keep unsent training answers, close test gaps.
6. DEV-176: refresh a screen after a write when its dialog was closed.
7. DEV-179: audit report in Portuguese for every changed field.
8. DEV-117: audit "Autor" filter beyond the first 100 users.
9. DEV-174: shrink athlete photos before upload.

**Moved to phase B** (visual, would be redone; Mateus agreed on 2026-12-14): DEV-148 (filters in the
URL and the table layout) and DEV-175 (coach mode polish). DEV-110 (visual polish) is cancelled:
phase B replaces it.

**Kept for later phases:** DEV-82 (deploy hardening, phase D) and DEV-209 (hands-on checklist, phase E).

## 5. Phase C: deliverables

- **Cleanup.** The Tech Lead lists every Markdown file that has no reader (old plans, review notes,
  duplicated guides) and Mateus approves the list before anything is deleted. Specs and plans that
  explain decisions move to `docs/archive/` or stay, as Mateus decides. `AGENTS.md`, the skills and
  the operations guides stay.
- **Manuals** (pt-BR, plain words, with screenshots taken on staging): one per role (coordenação and
  administração, treinador, atleta e responsável) and one for operations (backup, restore, deploy,
  create a user, what to do when something fails). Phase E changes the screens, so the screenshots are refreshed once after phase E.
- **Development report.** What was built per milestone, how it was built (agents, tests, reviews),
  numbers (tests, PRs, issues), decisions and risks, and what is left for later.

## 6. Phase D: security and legal

- Security ship-check (`securitymaxxing:ship-check`) on the final code, and `security-diff` on the
  PRs that need it. Blockers are fixed before phase E.
- DEV-82: one SSH key per environment, restricted `prod` environment, deploy that survives a dropped
  SSH session, pinned actions and images, **and the split of the app and the migration database
  roles** (M3-D10), which the audit log's append-only guarantee depends on.
- Legal: the texts are in `apps/site/content/legal/` and the questions for the lawyer are in
  `docs/legal-review-notes.md` (section 3 lists what the system does not do yet). Mateus sends both
  to the lawyer as soon as possible. The lawyer's answer is applied **before phase E**, so the
  client tests the final flow. It will probably need code: separate consent boxes (health, image,
  "I am the adult athlete or the legal guardian"), enforcing the image authorization on public
  posts, a deletion or anonymization path, guardian access after the athlete turns 18, and a way
  to collect consent from the athletes loaded at the cutover. These changes are in scope of
  phase D (see section 9) and become issues after the answer.

## 7. Phase F: cutover

Done only after the client approves in phase E. Each step is run by Mateus with exact commands from
the Tech Lead (which machine, success output, why). The order matters: nothing is sent to a real
person before the domain, the certificates and the e-mail domain work.

Prerequisites (before phase F starts, as issues in phase A or D):

- **Panel site URL at runtime (DEV-319, frontend, phase A).** `VITE_PUBLIC_SITE_URL` is baked into the web image at build time
  and `deploy.yml` never rebuilds an existing tag, so production would reuse the staging image and
  link to the staging Terms and Policy. The panel reads the site URL at runtime (or the image is
  built per environment). Check the same for `NEXT_PUBLIC_SITE_URL` in the site image.
- **Production compose and Caddy files in the repo, reviewed and tested** (like
  `deploy/tests/staging-compose.test.sh`): own network names (never `escolinha_staging*`), compose
  project `escolinha-prod`, no `seed-demo`, no `X-Robots-Tag noindex`, panel CSP, and its own proxy
  network with a narrow `TRUSTED_PROXY_CIDR` shared only with Caddy (D3: the shared `proxy`
  network would let other containers fake client IPs and call the revalidate endpoint).
- **Backups per environment.** `backup.sh` and `deploy.sh` take the backup bucket from the
  environment, not the default `escolinha-backups`. Prod cron and heartbeat, R2 lifecycle on the
  backups bucket, age key decision, weekly VPS snapshot and an external uptime monitor. The files
  buckets get object versioning or a sync, because only Postgres is backed up today.
- **Import of the current athletes.** There is no create-athlete route; the only path is the public
  form plus approval, and an athlete created otherwise has no consent. Decide with the lawyer
  answer how families give consent (for example, each family fills in the public form) and add the
  issue (promised for M10 by the M4 spec).
- **Rollback plan** written in the operations manual: redeploy the previous SHA; if a migration ran,
  restore the pre-deploy backup.

Steps:

1. **Domain control.** The client's `escolinhajp.com.br` is under Mateus's control at the DNS
   provider (open item of the system spec §11).
2. **DNS, certificates and e-mail domain.** Records for the site, the panel and the e-mail
   provider (SPF, DKIM, DMARC), certificate check.
3. **Production environment.** Production shares the VPS with staging (D3), so check memory, CPU
   and disk headroom first. Create the `prod` stack, the hostnames (`escolinhajp.com.br` for the
   site, `app.escolinhajp.com.br` for the panel), unique network aliases (`escolinha-prod-api`,
   `escolinha-prod-site`), a new `SITE_REVALIDATE_SECRET`, a new `POSTGRES_PASSWORD`, `APP_URL`,
   `TRUSTED_PROXY_CIDR`, the monthly notice e-mail and the GitHub `prod` environment secrets.
4. **Buckets.** Separate production buckets: private files, public site images
   (`escolinha-prod-public`) and backups. A separate API key for each.
5. **Variables.** `NEXT_PUBLIC_SITE_URL` and the panel site URL become
   `https://escolinhajp.com.br`.
6. **First production deploy** (a backup runs before it, DEV-82 applies), with the first admin
   created through `BOOTSTRAP_ADMIN_EMAIL`. The demo seed is never run on production (its guard
   refuses it). The "Texto em revisão jurídica" banner is removed once the lawyer approves.
7. **Restore drill on production, before real data**, with the result written in the operations
   manual (system spec §1: a restore is tested before real data is loaded).
8. **Data load.** The real athletes and guardians, then the invitations, inside the daily quota
   (DEV-248).
9. **Smoke test:** `/api/health`, site and panel.
10. **Training** of the client's staff with the manuals.
11. **Repository visibility:** reminder on 2027-01-01 to decide on making the repository private.

While phase E runs, staging holds only synthetic data: its public enrollment form is reachable on
the internet.

## 8. Decisions (Mateus, 2026-12-14)

- **D1 (DEV-171).** The answer to a training is not locked after a coach comments, and no "changed
  after the comment" mark is shown. The edit is only recorded in the audit log (DEV-317).
- **D2 (DEV-178).** News badges count the last 14 days and the next 7.
- **D3.** Production runs on the same VPS as staging for now (isolated by containers, networks and
  limits). Revisit if the load or the risk changes.
- **D4.** DEV-148 and DEV-175 move to phase B; DEV-110 is cancelled.

## 9. Out of scope

New features, new modules, a chat or push notifications (kept for after delivery), and any change
to the permission model, unless a phase-D legal or security finding or a phase-E finding requires
it. Phase-D changes are finished before phase E starts.

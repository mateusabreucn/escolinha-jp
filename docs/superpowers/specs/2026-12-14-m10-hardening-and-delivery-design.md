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
- The Tech Lead reviews a PR of this phase only when Mateus asks.
- What must not break: permissions, tests, 360 px layout, 44 px touch targets, pt-BR text and the
  contrast rules of `brand-guidelines` (updated by Mateus if the palette changes).
- Anything in section 4 that is only about looks moves to this phase (see the notes there).

## 4. Phase A queue

Two lanes run together: one backend and one frontend issue at a time. Order inside each lane:

**Backend lane**

1. DEV-248: keep invitation e-mails inside the daily sending quota (needed for the data load).
2. DEV-183: M5 leftovers (copy and delete races, audit of unlinked copies, unused column).
3. DEV-202: make a lost monthly attendance e-mail visible, two scheduler tests.
4. DEV-180: one Rio Verde date helper in shared and the API (alone: touches imports).
5. DEV-201: move justification limits to shared (alone: shared, API and panel).
6. DEV-178: news badges outside the current week (after decision D2).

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

**Moved to phase B** (visual, would be redone): DEV-148 (filters in the URL and the table layout; the
URL part can stay if Mateus prefers), DEV-175 (coach mode polish) and DEV-110 (visual polish; its
role is replaced by phase B).

**Kept for later phases:** DEV-82 (deploy hardening, phase D), DEV-209 (hands-on checklist, phase E),
DEV-171 (decision D1, then follow-up issues).

## 5. Phase C: deliverables

- **Cleanup.** The Tech Lead lists every Markdown file that has no reader (old plans, review notes,
  duplicated guides) and Mateus approves the list before anything is deleted. Specs and plans that
  explain decisions move to `docs/archive/` or stay, as Mateus decides. `AGENTS.md`, the skills and
  the operations guides stay.
- **Manuals** (pt-BR, plain words, with screenshots taken on staging): one per role (coordenação and
  administração, treinador, atleta e responsável) and one for operations (backup, restore, deploy,
  create a user, what to do when something fails).
- **Development report.** What was built per milestone, how it was built (agents, tests, reviews),
  numbers (tests, PRs, issues), decisions and risks, and what is left for later.

## 6. Phase D: security and legal

- Security ship-check (`securitymaxxing:ship-check`) on the final code, and `security-diff` on the
  PRs that need it. Blockers are fixed before phase E.
- DEV-82: one SSH key per environment, restricted `prod` environment, deploy that survives a dropped
  SSH session, pinned actions and images.
- Legal: the texts are in `apps/site/content/legal/` and the questions for the lawyer are in
  `docs/legal-review-notes.md`. Mateus sends both to the lawyer as soon as possible; the answer is
  applied before the cutover. The lawyer's text must also decide where the enrollment contract is
  shown to the family (image use).

## 7. Phase F: cutover

Done only after the client approves in phase E. Each step is run by Mateus with exact commands from
the Tech Lead (which machine, success output, why).

1. **Production environment.** Decide if production gets its own VPS (the system spec asks to
   re-evaluate this before real data). Create the `prod` stack, the production hostnames
   (`escolinhajp.com.br` for the site, `app.escolinhajp.com.br` for the panel), unique network
   aliases (`escolinha-prod-api`, `escolinha-prod-site`), a new `SITE_REVALIDATE_SECRET`.
2. **Buckets.** Separate production buckets: private files, public site images
   (`escolinha-prod-public`) and backups. A separate API key for each.
3. **Variables.** `VITE_PUBLIC_SITE_URL` and `NEXT_PUBLIC_SITE_URL` become `https://escolinhajp.com.br`;
   the e-mail sender domain is verified at the e-mail provider (SPF and DKIM).
4. **First production deploy** (a backup runs before it, DEV-82 applies).
5. **Data load.** The real athletes and guardians, with invitations sent inside the daily quota
   (DEV-248). The demo seed is never run on production (its guard refuses it).
6. **Restore drill on production**, with the result written in the operations manual.
7. **Domain switch** at the DNS provider, certificate check, `/api/health`, site and panel smoke test.
8. **Training** of the client's staff with the manuals.
9. **Repository visibility:** reminder on 2027-01-01 to decide on making the repository private.

## 8. Decisions that wait for Mateus

- **D1 (DEV-171).** After a coach comments on a training answer, should the athlete or guardian still be
  able to change it? Recommendation: do not lock it, keep the earlier values in the audit log and
  show "alterada depois do comentário" to the coach.
- **D2 (DEV-178).** The window for the news badges. Recommendation: the last 14 days and the next 7.
- **D3.** Production VPS: the same server as staging or a separate one (cost against isolation).
- **D4.** Which of section 4's moved issues (DEV-148, DEV-175) stay in phase A.

## 9. Out of scope

New features, new modules, a chat or push notifications (kept for after delivery), and any change
to the permission model, unless a phase-E finding requires it.

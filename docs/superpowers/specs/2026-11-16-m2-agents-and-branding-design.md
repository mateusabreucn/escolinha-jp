# M2 — Agents & Branding v1 (milestone spec)

> **Status:** draft for review · **Date:** 2026-11-16 · **Window:** Mon 11-16 – Tue 11-17 (evenings, ~5 h)
> **Parent:** `2026-11-12-escolinha-jp-system-design.md` (§8.5 agents and skills, §9 milestones)

## 1. Goal

**Agents.** Every AI session on this repo, in any tool, finds the same short rules and the same project skills. That way Mateus stops repeating conventions, and every issue from M3 on can name the skills it needs. M3–M10 are written and reviewed by agents, and review time is the bottleneck. Conventions that agents follow on the first try save review rounds.

**Branding v1.** The panel and site stop using the neutral placeholder look and use the client's identity: indigo and yellow, the emblem and the JP shield. The first client demo (end of M4) then looks like their foundation. This is raster-based now. Vectors replace the rasters when the logo PDF arrives, with no code changes beyond regenerating the assets.

## 2. Scope

**In:**
- `AGENTS.md`, `CLAUDE.md` and an `.agents/` source folder with symlinks
- eleven project skills: the ten planned ones plus `brand-guidelines`
- three subagents
- the Linear issue template and a GitHub PR template
- a consistency check in CI
- brand tokens, brand assets (PWA icons, favicons, emblem) and the brand applied to the panel shell, the login page and the site placeholder
- corrections to the system spec

**Non-goals:**
- a skill router (deferred, system spec §8.5)
- Codex- or Cursor-specific agent files beyond what they read natively (`AGENTS.md`, `.agents/skills/`)
- dark mode
- a custom or display font
- the real homepage (M9)
- the vector logo (pending from the client)

**Anti-goals** (would make M2 a failure even if it "works"):
- **Long skills that agents skim.** Each `SKILL.md` stays at or below about 150 lines. It holds rules and pointers to real files, not tutorials.
- **Skills that contradict the code or the specs.** A skill describes the code as it exists, or states a rule from the system spec. Where the code doesn't exist yet, the rule is marked *"first implemented in M3"*, and that M3 issue updates the skill.
- **Brand misuse that breaks accessibility.** Yellow text on white (1.18:1), stretched logos and low-contrast states are all failures.

## 3. Constraints

- The schedule is tight: M3 is behind. M2 should take about two evenings of review. It doesn't touch the API, the database or infrastructure.
- Code, docs, skills and agents are in English. All end-user UI is in pt-BR.
- The commit and PR rules from 2026-11-16 apply:
  - no AI attribution anywhere
  - the branch name is exactly the issue ID (`DEV-90`)
  - every PR targets `dev` and has a Conventional title, a brief description, bullet points of the changes and a "How to test" section
- The frontend agent owns `apps/web`, `apps/site` and `packages/design-tokens`. The backend agent owns `apps/api`, `packages/shared`, the schema and the contract (system spec §8.3).
- WCAG 2.1 AA on core flows. Touch targets are at least 44 px. The design starts at 360 px.

## 4. Approaches

### 4.1 Where agent rules live

| Option | Trade-off |
|---|---|
| **A. `.agents/` as the source of truth, symlinked into `.claude/` (chosen)** | One copy, readable by every tool. Codex reads `AGENTS.md` and `.agents/skills/` natively. Claude Code reads `.claude/skills/` and `.claude/agents/`, so those are symlinks. It's the same pattern as Mateus's home folder (`~/.claude/skills/* → ~/.agents/skills/*`). Already decided in system spec §5.1/§8.5. |
| B. Files directly in `.claude/` | Simplest, but it ties the rules to one tool. Rejected. |
| C. One big `AGENTS.md` with every convention | Every session loads everything and wastes context. Rejected. Rules that matter on every task go in `AGENTS.md`; the rest goes in skills that load on demand. |

### 4.2 Where brand rules live (my call)

A dedicated **`brand-guidelines`** skill, separate from `ui-language-ptbr`. Copy and visuals are loaded by different tasks: a form's error messages don't need logo rules, and an icon change doesn't need the date-format rules.

### 4.3 How brand assets are produced (my call)

| Option | Trade-off |
|---|---|
| **A. A small generator script (`pnpm brand:assets`, using `sharp`) that reads the source images and writes the sized outputs, which are committed (chosen)** | It's re-runnable when the vector PDF arrives: swap the source and re-run. Outputs are reviewable in the PR. `sharp` is a dev dependency only, not in any Docker image. |
| B. Export once by hand (ImageMagick) and commit the outputs | Faster today, but the work has to be redone by hand when the vectors arrive. Rejected. |
| C. Generate icons during the app build | Adds a native dependency to every Docker build and CI run. Rejected. |

## 5. Deliverables — Agents

### 5.1 Layout

```
AGENTS.md                         short rules + index (the single source)
CLAUDE.md                         "@AGENTS.md" import + one line
.agents/
  skills/<name>/SKILL.md          11 project skills
  agents/<name>.md                3 subagents (Claude Code frontmatter)
  templates/linear-issue.md       issue template (mirrors the existing DEV issues)
.claude/
  skills/<name>  -> ../../.agents/skills/<name>     (relative symlinks, committed)
  agents/<name>.md -> ../../.agents/agents/<name>.md
.github/pull_request_template.md
scripts/check-agents.ts           consistency check (Node 24, no dependencies)
scripts/tsconfig.json             makes root scripts visible to type-aware ESLint and tsc
```

### 5.2 `AGENTS.md` (≤ 100 lines)

Sections, in this order:
1. The project in two lines, with links to the system spec and the current milestone spec.
2. **Language:** English for code, docs and commits; pt-BR for everything the end user sees; never Portuguese in identifiers or enum values.
3. **Non-negotiables:**
   - TDD (tests from the acceptance criteria first)
   - contract-first API (never hand-edit `packages/api-client`)
   - the API is the permission authority
   - no secrets in the repo
   - one issue = one branch = one small PR against `dev`
   - no AI attribution
4. **Start of every task:** load `task-intake`.
5. **Commands:** install, dev, lint, typecheck, test, test:integration, test:e2e, api:spec/client/check, brand:assets, agents:check.
6. **Repo map** (one line per top-level folder).
7. **Ownership for parallel agents** (system spec §8.3, condensed).
8. **Skill index:** name → one line "use when…", for every skill in `.agents/skills/`.
9. **Subagent index.**

`CLAUDE.md` contains `@AGENTS.md` (Claude Code's import syntax) plus one line saying that `AGENTS.md` is the source and should be edited there.

### 5.3 Skills

Format: `SKILL.md` with frontmatter `name` (equal to the folder name) and `description` (third person, says *when* to use it, ≤ 300 chars). The body has rules, a checklist and links to real files. Skills build on Superpowers and on the installed skills (`design-taste-frontend`, `responsive-design`, `securitymaxxing:*`); they never duplicate them.

| Skill | Use when | Must cover (sources) |
|---|---|---|
| `task-intake` | Starting work on any Linear issue | Read the whole issue and its comments. If the session's model doesn't match the issue's model label, warn Mateus in one line and continue (the label is a recommendation; native runs use one model for a whole milestone). Check that blockers are Done. Load only the listed skills. Branch `DEV-NN` from the latest `dev`. Move the issue to In Progress. Restate the acceptance criteria as a test list. Ask before coding if anything is unclear. (System spec §8.2) |
| `commit-and-pr` | Committing, pushing, opening a PR | Conventional Commits as enforced by commitlint, using the scopes found in the git history (`api`, `web`, `site`, `infra`, `ci`, `docs`, `tokens`, `agents`…). Branch = issue ID. The PR targets `dev`, never another feature branch (M1 lesson: merge bottom-up). The PR body follows the template. No `Co-Authored-By`, no "Generated with" footer. `gh pr create` example. Never merge generated files by hand: rebase and regenerate. |
| `api-route-and-contract` | Adding or changing an API route | Zod schemas for params, query, body and **every** response status; the response schema acts as an allowlist; `tags` and `summary`. Then `pnpm api:spec && pnpm api:client`, commit the result, and `api:check` must pass. Route stubs come first so the frontend can build against MSW. The shared error response shape is marked *first implemented in M3*. (System spec §5.3; `modules/health/health.routes.ts`) |
| `api-module-structure` | Creating or extending an API module | `apps/api/src/modules/<module>/` holds `<module>.routes.ts`, `.service.ts`, `.repository.ts`, `.schemas.ts`, `.policy.ts`, `*.test.ts` and `*.int.test.ts`. Plugins get their dependencies through options (like `healthRoutes`). Tables live in `src/db/schema/<table>.ts`, re-exported from the index. `db:generate` produces migrations, with one schema change per PR, merged first. Permission checks and audit calls go in the service layer. |
| `web-feature-structure` | Building panel UI | `apps/web/src/features/<feature>/` holds pages, components, hooks and tests. Shared primitives go in `components/ui`; routes are registered in `router.tsx`. Data comes only through the generated TanStack Query hooks, never raw `fetch`. Forms use react-hook-form with Zod from `packages/shared`. Mobile-first at 360 px; touch targets `min-h-11`. Loading, empty and error states, all in pt-BR. Refers to `design-taste-frontend` and `responsive-design`. |
| `permissions-rbac` | Any route or UI that reads or changes protected data | Stored roles vs derived roles. `can(user, action, resource)` lives in `packages/shared`. Each module has a policy file, found by a registry. Relationship rules. Locked fields (`cpf`, `birth_date`). The table of sensitive data tiers. The API is the authority; the front end only hides UI. **Every protected route has a denied-access integration test.** The registry and `can()` are marked *first implemented in M3*. (System spec §3.2–3.4) |
| `testing-conventions` | Writing any test | Unit tests are `*.test.ts(x)` next to the code. Integration tests are `*.int.test.ts` with `apps/api/test/helpers/test-database.ts` (Testcontainers). Web tests use Testing Library + MSW (`src/test/msw-server.ts`). E2E uses Playwright in `e2e/` with the mobile viewport by default. Red → green → refactor. Test names describe behaviour. What to test at each layer, and the commands. |
| `ui-language-ptbr` | Writing any user-visible text | Everything the user sees is in pt-BR: labels, errors, `aria-label`, titles, emails. Enum → label maps. Dates `dd/MM/yyyy`, 24 h time, timezone `America/Sao_Paulo`, `Intl` with `pt-BR` for numbers. CPF and phone masks. Tone: "você", short and friendly, no jargon. A starter glossary (atleta, responsável, treinador(a), turma/grupo, treino, chamada/presença, inscrição…) taken from the system spec; terms the client hasn't confirmed are marked as provisional. |
| `brand-guidelines` | Any visual change in web or site | §6.1 palette and roles; contrast rules; logo usage (§6.2); asset paths; how to regenerate (`pnpm brand:assets`); the vector swap procedure. |
| `review-checklist` | Reviewing a PR or a milestone (used by `reviewer`) | Acceptance criteria met; tests written first and meaningful; contract regenerated; permission checks plus a denied test; pt-BR UI; 360 px; a11y basics; brand rules; no secrets; safe migrations; conventions followed. **Output format:** findings ranked by severity with `file:line`, then a verdict. One fresh review per milestone, plus one per PR when Mateus asks. |
| `security-checklist` | Issues labelled `security`, before merge | Authorization on every route; Zod on every input; parameterized queries only; no sensitive values in logs or audit entries; upload rules; rate limits; cookie flags; CSP; secrets only in env; LGPD data tiers. Then run `securitymaxxing:diff`. (System spec §5.2, §7) |

### 5.4 Subagents (`.agents/agents/`, Claude Code format)

| Agent | Model | Tools | Scope |
|---|---|---|---|
| `reviewer` | `opus` (strongest) | Read, Grep, Glob, Bash (git diff, running tests; never edits) | Loads `review-checklist` (plus `security-checklist` when the issue is labelled `security`). Reviews a PR or a milestone range. Returns ranked findings. |
| `backend-implementer` | inherit | All edit tools | Only `apps/api`, `packages/shared`, `packages/api-client` (through scripts), migrations. Loads `task-intake` first. |
| `frontend-implementer` | inherit | All edit tools | Only `apps/web`, `apps/site`, `packages/design-tokens`. Never touches the schema or the contract. Loads `task-intake` first. |

Implementers are used only for parallel runs (system spec §8.5). The default is native execution in the main session.

### 5.5 Templates

- **`.agents/templates/linear-issue.md`** mirrors the existing DEV issues (for example DEV-73):
  - Header lines: **Recommended model** (with a reason), **Parallel-safe**, **Blocked by**, **Spec** (with §), **Plan** (file and task), **Skills to load**, **Files/modules touched**, **Security level**.
  - Sections: `## Goal`, `## Acceptance criteria` (checkboxes), `## Test plan`, and an optional collapsible `+++ Agent notes`.
  - Labels: one *Modelo* label (`opus`/`sonnet`/`haiku`), one *Área* label (`agents`/`api`/`web`/`site`/`infra`…), one type label (`Feature`/`Chore`/`Improvement`/`Bug`), plus `agent-ready` when complete and `security` when sensitive. Priority and assignee follow the milestone.
- **`.github/pull_request_template.md`:** a Conventional title (the title field, not the body), then `## Summary` (1–2 lines and `Closes DEV-NN`), `## Changes` (bullets) and `## How to test` (steps).

### 5.6 Consistency check — `pnpm agents:check`

`scripts/check-agents.ts`, run by Node 24 directly. It's added to CI's quality job. It fails when any of the following is true:
- an `.agents/skills/*` folder has no `SKILL.md`
- a `SKILL.md` frontmatter `name` doesn't match its folder, or `description` is missing
- a skill or agent has no matching symlink under `.claude/`, or the symlink points to the wrong place
- a skill isn't listed in the `AGENTS.md` skill index (or an index entry has no skill)
- a `SKILL.md` exceeds 200 lines (hard cap; the target is 150)

TDD: write the check first and run it against the empty layout (red). Deliberately break one symlink once to confirm it fails.

## 6. Deliverables — Branding v1

> **Superseded by Branding v3 (D24, DEV-91).** The client keeps the original emblem, and the palette is now Azul JP `#004FA6` (primary), Amarelo JP `#FFCC00` (accent) and Índigo JP `#1E083F` (text). The values and asset list below are historical; the current rules are in the `brand-guidelines` skill and `packages/design-tokens/src/tokens.css`.

### 6.1 Tokens (`packages/design-tokens/src/tokens.css`)

Token names stay; values change; three tokens are added (`accent`, `accent-foreground`, `ring`).

| Token | Value | Role |
|---|---|---|
| `--color-primary` | `#1E0A40` | Deep indigo: buttons, header, links |
| `--color-primary-foreground` | `#FFFFFF` | Text on indigo (17.9:1) |
| `--color-accent` **(new)** | `#FEF100` | Yellow: active nav, highlights, badges. **Background only.** |
| `--color-accent-foreground` **(new)** | `#1E0A40` | Text on yellow (15.2:1) |
| `--color-ring` **(new)** | `#1E0A40` | Focus outline on light surfaces (use `accent` for the outline on indigo surfaces) |
| `--color-background` | `#FFFFFF` | |
| `--color-foreground` | `#1A1530` | Body text (17.6:1) |
| `--color-muted` | `#F4F2F8` | Indigo-tinted surface |
| `--color-muted-foreground` | `#5B5570` | Secondary text (7.1:1 on white, 6.4:1 on muted) |
| `--color-border` | `#E4E0EC` | |
| `--color-success` / `--color-danger` | unchanged (`#15803D`, `#B91C1C`) | |
| `--shadow-*` | same geometry, tinted `rgb(30 10 64 / …)` | |

The values were sampled from the client's images (shield `#FEF100`, letters `#1E0A40`).

**Tests:**
- The token contract includes the new names.
- A **contrast test** parses `tokens.css` and asserts WCAG ≥ 4.5:1 for:
  - foreground / background
  - primary-foreground / primary
  - accent-foreground / accent
  - muted-foreground / background
  - muted-foreground / muted
- A guard test in `packages/design-tokens` scans `apps/web/src` and `apps/site/src`, and fails on any `text-accent` class (yellow text). `text-accent-foreground` is allowed. It lives in design-tokens because the site has no test runner and the brand rules belong to the tokens package.

### 6.2 Assets

The source images (raster, provided by the client's site) are committed early, in DEV-84, under `packages/design-tokens/brand/source/` with clean names, so they can't be lost if the chat attachments disappear:
- `emblem.webp`: runner + "ESCOLINHA JP" ribbon, transparent, 152×149
- `emblem-outlined.webp`: the same emblem with a white outline, transparent, 180×191 (for use on coloured backgrounds later)
- `shield.webp`: JP shield, transparent, 424×512. The file the client sent is named `.png` but is really a WebP.

`pnpm brand:assets` (`packages/design-tokens/scripts/generate-brand-assets.ts`, using `sharp`) writes:

| Output | Spec |
|---|---|
| `apps/web/public/icons/icon-192.png`, `icon-512.png` | Shield centred on a transparent background, fit inside the square |
| `apps/web/public/icons/maskable-512.png` | Shield inside the 80% safe zone on a solid indigo background |
| `apps/web/public/icons/apple-touch-icon-180.png` | Shield on indigo (opaque; iOS shows transparency as black) |
| `apps/web/public/icons/favicon-32.png`, `favicon-16.png` | Shield |
| `apps/web/public/brand/shield-mark.png` | Shield, 64 px tall (header mark at 2×) |
| `apps/web/public/brand/emblem.webp` | Copy of the source |
| `apps/site/src/app/icon.png` (32), `apple-icon.png` (180) | Next.js file conventions |
| `apps/site/public/brand/emblem.webp` | Copy |

A test checks that every file the manifest and the layouts reference exists and has the expected pixel size (read from the PNG header). The script is idempotent: re-running it produces no git diff.

**Logo rules (go into `brand-guidelines`):**
- The emblem is used for the login page and the site. It is never shown wider than **80 CSS px** until vectors arrive, because the source is 152 px wide and anything bigger blurs on 2× screens.
- The shield is used for icons and for the header mark (24–32 px).
- Never stretch, recolor, rotate or add effects. Keep clear space of at least ¼ of the logo's width.
- On indigo backgrounds, the shield is used as-is (the yellow shield reads well). The emblem goes on white or muted backgrounds only.

### 6.3 Applying the brand

| Where | Change |
|---|---|
| Panel header | Indigo background (unchanged token name, new value). The shield mark (`shield-mark.png` at 28 px tall, `alt=""` because the text sits next to it) goes before "Escolinha JP". |
| Sidebar (≥ md) | The active item has the yellow background with indigo text. Inactive items use `muted-foreground`, and hover uses `muted`. |
| Bottom nav (< md) | The active item has indigo **semibold** text plus a 3 px yellow indicator bar at the top edge of the item. Inactive items use `muted-foreground`. The state never relies on colour alone: weight and `aria-current` change too. |
| Focus | `ring` on light surfaces, `accent` on the indigo header. |
| Login (`/entrar`) | The emblem is centred above the "Entrar" heading, at 80 px wide, `alt="Escolinha JP"`. |
| PWA | `theme_color` `#1E0A40`, `background_color` `#FFFFFF`. `<meta name="theme-color">` is set to indigo. The manifest gets the new icons, plus the apple-touch-icon and favicons in `index.html`. |
| Site placeholder | The emblem sits above the heading, which is indigo with a short yellow underline bar. "Site em construção." is kept, and favicon/apple icon are set through the Next.js conventions. |

The existing tests and E2E smoke stay green; the visible texts are unchanged. The PR includes screenshots at 360 px and 1280 px of the panel home, the login page and the site.

## 7. Documentation updates

- **System spec:**
  - §8.4: branches are named with the issue ID (`DEV-90`); one fresh reviewer per milestone (per PR on request); `securitymaxxing:diff` on `security` issues.
  - §8.5: eleven skills, including `brand-guidelines`.
  - §9: the M2 row becomes "Agents & Branding", Mon 11-16 – Tue 11-17.
  - §12: add D23 (Branding v1 from raster in M2, vectors when the PDF arrives).
- **README:** a short "Working with AI agents" pointer to `AGENTS.md`.
- **Linear** (done 2026-11-16):
  - The milestone is renamed "M2 — Agents & Branding", with the target date 2026-11-17.
  - The milestone description is updated.
  - The M4 milestone line "Branding applied if the logo has arrived" changes to "vector logo swap if the PDF has arrived".

## 8. Issue breakdown (one PR each)

| ID | Issue | Model | Area | Blocked by | Parallel-safe |
|---|---|---|---|---|---|
| DEV-84 | Agent scaffold: `AGENTS.md`, `CLAUDE.md`, `.agents/` layout and symlinks, `agents:check` + CI, three subagents, Linear and PR templates, documentation updates (§7) | sonnet | agents | — | — (first) |
| DEV-85 | Process skills: `task-intake`, `commit-and-pr`, `testing-conventions`, `review-checklist`, `security-checklist` | opus | agents | DEV-84 | yes (with DEV-86/87/88) |
| DEV-86 | Code skills: `api-route-and-contract`, `api-module-structure`, `permissions-rbac`, `web-feature-structure`, `ui-language-ptbr`, `brand-guidelines` | opus | agents | DEV-84 | yes (with DEV-85/87/88) |
| DEV-87 | Brand tokens and assets: palette, new tokens, contrast and yellow-text guard tests, source images, `brand:assets`, PWA manifest, favicons for web and site | sonnet | web | DEV-84 (logo sources) | yes (with DEV-85/86) |
| DEV-88 | Brand applied: header mark, nav active states, focus, login emblem, site placeholder, screenshots | sonnet | web | DEV-87 | yes (with DEV-84/85/86) |

**Execution** is native, as in M1: one session implements every issue, then one fresh reviewer checks the milestone. The model labels are recommendations (Opus for the skills, because they shape every later issue). In a single-model run, `task-intake` warns about a mismatch instead of stopping. DEV-85 and DEV-86 each edit only their own skills' `AGENTS.md` index rows. DEV-84 creates all eleven rows up front, so they never conflict. DEV-87 waits for DEV-84 because DEV-84 commits the logo sources and the root `package.json` scripts.

## 9. Definition of done

- `pnpm agents:check`, lint, typecheck, unit, integration and E2E are green in CI.
- A fresh Claude Code session in the repo lists the eleven project skills and three agents. `AGENTS.md` loads through `CLAUDE.md`.
- The panel and site on staging show the brand. The PWA installs with the shield icon and an indigo theme on an Android phone. Chrome DevTools → Application → Manifest shows no errors, and the maskable icon previews correctly (maskable.app).
- Contrast tests pass, and no yellow text appears on light backgrounds.
- The documentation updates (§7) are merged, and the Linear milestone is renamed.
- M2 is promoted to staging after one fresh review.

## 10. Left to the builder

- Exact wording and examples inside each skill, within the "must cover" list and the line limits.
- The structure of the `check-agents.ts` script (no dependencies; clear error messages).
- The sizing details of the generator (padding values), within the safe-zone rule.
- Class-level styling of the active nav states, within the token roles above.

# M2 Agents & Branding Implementation Plan

> **Execution:** native, as in M1. One session implements every task with superpowers:executing-plans, one PR per task, then one fresh reviewer (the `reviewer` subagent, strongest model) checks the whole milestone. Steps use checkbox (`- [ ]`) syntax for tracking. Suggested session model: Opus, because Tasks 2–3 write the skills every later issue depends on. Sonnet is fine for Tasks 1, 4 and 5 if they run in a separate session.

**Goal:** Every AI session on the repo shares one set of rules, skills and subagents, kept consistent by CI. The panel and site carry the Escolinha JP brand (indigo and yellow, the JP shield, the emblem).

**Architecture:** `.agents/` is the single source for skills, subagents and templates. `.claude/` holds only relative symlinks into it. `AGENTS.md` is the always-loaded rule sheet and index; `CLAUDE.md` imports it. A dependency-free Node script (`scripts/check-agents.ts`) enforces the layout in CI. Branding changes only token values in `packages/design-tokens`, adds three tokens, and generates every icon from committed source images with a `sharp` script whose outputs are committed.

**Tech Stack:** Node 24 (runs `.ts` directly through type stripping), Vitest, `sharp` (dev only), Tailwind v4, React 19, Next.js 16, vite-plugin-pwa, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-16-m2-agents-and-branding-design.md` (parent: `docs/superpowers/specs/2026-11-12-escolinha-jp-system-design.md`)

**Linear:** milestone "M2 — Agents & Branding". Each task is one issue (ID in the heading) and one PR into `dev`.

## Global Constraints

- Code, docs, skills, agents and commits are in English. Every string a user sees is in pt-BR. Identifiers and enum values are never in Portuguese.
- The branch name is exactly the issue ID (`DEV-84`). PRs target `dev`, never another feature branch.
- Commit messages and PR bodies have no `Co-Authored-By` trailer and no "Generated with" footer.
- PR body: `## Summary` (1–2 lines + `Closes DEV-NN`), `## Changes` (bullets), `## How to test`.
- Commit scopes: `agents`, `tokens`, `web`, `site`, `ci`, `docs`.
- Every `SKILL.md` must stay within its line limits: target ≤ 150 lines, hard cap 200 (enforced). `AGENTS.md` ≤ 100 lines.
- Scripts run by Node directly: use explicit `.ts` import extensions; no `enum`, no `namespace`, no parameter properties (type-stripping limits).
- No new runtime dependencies. `sharp` is a devDependency of `@escolinha/design-tokens` only.
- Token values, asset sizes and UI roles are copied verbatim from spec §6. Never use yellow (`accent`) as text or as a foreground on a light surface.
- Model labels on the issues are recommendations. In a native run on one model, `task-intake` warns about a mismatch and continues.
- Merge order: DEV-84 first (it commits the logo sources and root scripts), then DEV-85/86/87 in any order; DEV-87 before DEV-88.

## Review Focus

1. **A symlink replaced by a regular file or a copied folder** (editor, `core.symlinks=false`, a careless `cp -r`) → `agents:check` fails and names the path. (Task 1, test `rejects a skill that is a copy instead of a symlink`)
2. **Yellow text hidden behind a variant prefix** (`hover:text-accent`, `md:text-accent`, `group-hover:text-accent`) → the guard catches it; `text-accent-foreground` passes. (Task 4, `findYellowTextClasses` fixtures)
3. **Maskable icon cropped by a circular launcher mask** → every pixel outside the 80% safe-zone circle of `maskable-512.png` is indigo background. (Task 4, test `maskable icon keeps the shield inside the safe zone`)
4. **Active and inactive bottom-nav items told apart by colour only** → the active item also has `font-semibold` and `aria-current="page"`. (Task 5, shell test)
5. **Login page at 360 px with the emblem added** → no horizontal overflow. (Task 5, E2E overflow test extended to `/entrar`)

---

## Dependency map

```
T1 DEV-84 scaffold + logo sources ──┬── T2 DEV-85 process skills
                                    ├── T3 DEV-86 code skills
                                    └── T4 DEV-87 tokens + assets ── T5 DEV-88 brand applied
```

Suggested sessions: Mon evening T1 + T4; Tue evening T5, T2, T3; then one fresh review of the milestone range and promotion to staging.

---

### Task 1 (DEV-84): Agent scaffold, subagents, templates and `agents:check`

**Files:**
- Create: `scripts/tsconfig.json`, `scripts/check-agents.ts`, `scripts/check-agents.test.ts`
- Create: `packages/design-tokens/brand/source/{emblem.webp,emblem-outlined.webp,shield.webp}` (logo sources, committed early so they can't be lost; Task 4 uses them)
- Create: `AGENTS.md`, `CLAUDE.md`
- Create: `.agents/skills/<name>/SKILL.md` × 11 (stubs), `.agents/agents/{reviewer,backend-implementer,frontend-implementer}.md`, `.agents/templates/linear-issue.md`
- Create (symlinks): `.claude/skills/<name>` → `../../.agents/skills/<name>`; `.claude/agents/<name>.md` → `../../.agents/agents/<name>.md`
- Create: `.github/pull_request_template.md`
- Modify: `package.json` (scripts `agents:check`, `test:scripts`), `.github/workflows/ci.yml` (quality job), `README.md`, `docs/superpowers/specs/2026-11-12-escolinha-jp-system-design.md` (§8.4, §8.5, §9, §12)

**Interfaces:**
- Produces: `checkAgents(root: string): string[]` from `scripts/check-agents.ts`. It returns one human-readable error per problem and an empty array when the layout is valid. When the file is run directly, it prints the errors and exits 1 if there are any, or prints `agents:check OK (11 skills, 3 agents)` and exits 0.
- Produces: the `AGENTS.md` index format that Tasks 2–3 edit. Under the heading `## Skills`, one table row per skill: ``| `<name>` | <use when> |``. Under `## Subagents`, the same format.

- [ ] **Step 0: Commit the logo sources and the scripts tsconfig.** Copy the client's logos from the T3 attachments; if the files are gone, ask Mateus to re-attach them:

```bash
A=/home/dev-unirv/.t3/userdata/attachments/849914c3-76f7-4f9b-9423-4a864709c061
D=packages/design-tokens/brand/source
mkdir -p $D
cp $A-1bbe2753-3c5f-4e11-83de-d2d3057eea62.webp $D/emblem.webp
cp $A-27ed8176-95ba-4d25-9d20-d6472f2f9817.webp $D/emblem-outlined.webp
cp $A-5e8d3fa2-a252-4aeb-9522-2a100f0c9bbb.png  $D/shield.webp
```

Create `scripts/tsconfig.json`. Without it, lint-staged's type-aware ESLint rejects any root `scripts/*.ts` with "was not found by the project service" (verified on 2026-11-16):

```json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": { "noEmit": true, "allowImportingTsExtensions": true, "types": ["node"] },
  "include": ["*.ts"]
}
```

- [ ] **Step 1: Write the failing tests** in `scripts/check-agents.test.ts`. Each test builds a fixture repo in `fs.mkdtempSync(os.tmpdir())` with a helper `makeRepo({ skills, agents, index })`, then asserts on `checkAgents(dir)`:
  - `accepts a valid layout` → `[]`
  - `rejects a skill folder without SKILL.md` → one error containing `.agents/skills/foo` and `SKILL.md`
  - `rejects a frontmatter name that differs from the folder` → error containing `name "bar" does not match folder "foo"`
  - `rejects a skill without a description` → error containing `description`
  - `rejects a missing .claude symlink` → error containing `.claude/skills/foo`
  - `rejects a skill that is a copy instead of a symlink` (a real folder at `.claude/skills/foo`) → error containing `not a symlink`
  - `rejects a symlink pointing elsewhere` → error containing `../../.agents/skills/foo`
  - `rejects a skill missing from the AGENTS.md index` and `rejects an index row with no skill` → errors naming the skill
  - `rejects a SKILL.md longer than 200 lines`
  - `applies the frontmatter, symlink and index rules to .agents/agents/*.md`

- [ ] **Step 2: Run them and see them fail**
  Run: `pnpm exec vitest run --dir scripts`
  Expected: FAIL. `checkAgents` doesn't exist yet.

- [ ] **Step 3: Implement `checkAgents(root: string): string[]`** in `scripts/check-agents.ts` using only `node:fs` and `node:path`.
  - Frontmatter: the first `---\n…\n---` block; read the `name:` and `description:` lines with a regex.
  - Symlinks: use `fs.lstatSync(...).isSymbolicLink()` and compare `fs.readlinkSync` with the exact relative target.
  - Index: collect the `` `name` `` cells from table rows under `## Skills` and `## Subagents`, up to the next `## ` heading.
  - Main guard: `if (import.meta.url === pathToFileURL(process.argv[1]).href)`.
  - Add root scripts `"agents:check": "node scripts/check-agents.ts"` and `"test:scripts": "tsc -p scripts && eslint scripts && vitest run --dir scripts"`. Root files aren't covered by the per-package `pnpm lint`/`pnpm typecheck`, so this script is the only place they get type-checked and linted.

- [ ] **Step 4: Run the tests and see them pass**
  Run: `pnpm test:scripts`
  Expected: PASS (11 tests).

- [ ] **Step 5: Run the check on the real repo and see it fail**
  Run: `pnpm agents:check`
  Expected: exit 1 with "AGENTS.md not found" (or equivalent), because nothing exists yet.

- [ ] **Step 6: Create the 11 skill stubs.** Each stub has frontmatter with the final `name` and `description` below, and the body `TODO: written in DEV-85.` (process skills) or `TODO: written in DEV-86.` (code skills).

  | name | description |
  |---|---|
  | `task-intake` | Use when starting work on any Linear issue (DEV-NN): reads the full issue, checks the model label and blockers, loads only the listed skills, creates the branch and turns the acceptance criteria into a test list. |
  | `commit-and-pr` | Use when committing, pushing or opening a pull request in this repo: Conventional Commits, branch named exactly after the issue ID, PRs into dev only, fixed brief PR body, no AI attribution. |
  | `testing-conventions` | Use when writing or changing any test: where unit, integration (Testcontainers), web (Testing Library + MSW) and E2E (Playwright) tests live, how they are named, and the commands that run them. |
  | `review-checklist` | Use when reviewing a PR or a milestone range: the checklist every change is held to and the ranked findings format (severity, file:line, verdict). |
  | `security-checklist` | Use when an issue is labelled security, before merge: authorization, input validation, data tiers, secrets and headers checklist, then run securitymaxxing:diff. |
  | `api-route-and-contract` | Use when adding or changing an API route: Zod schemas for every input and response status, OpenAPI export and client regeneration, and the api:check gate. |
  | `api-module-structure` | Use when creating or extending an API module: the file layout under apps/api/src/modules, plugin options, Drizzle schema and migrations, and where permission checks and audit calls go. |
  | `permissions-rbac` | Use when a route or screen reads or changes protected data: stored and derived roles, can(), module policies, relationship rules, locked fields, sensitive data tiers and the mandatory denied-access test. |
  | `web-feature-structure` | Use when building panel UI in apps/web: feature folders, routing, data through generated TanStack Query hooks, forms, mobile-first layout and loading, empty and error states. |
  | `ui-language-ptbr` | Use when writing any text a user sees (panel, site, emails): Brazilian Portuguese copy, tone, glossary, and date, number, CPF and phone formats. |
  | `brand-guidelines` | Use when making any visual change in apps/web, apps/site or packages/design-tokens: palette roles, contrast rules, logo usage, brand asset paths and how to regenerate them. |

- [ ] **Step 7: Write the three subagents** in `.agents/agents/`, with frontmatter `name`, `description`, `model` and (reviewer only) `tools`. Spec §5.4 sets the values.
  - `reviewer`: `model: opus`, `tools: Read, Grep, Glob, Bash`. Body:
    1. Never edit files.
    2. Load `review-checklist` (and `security-checklist` for `security` issues).
    3. Inputs are a PR number or a git range.
    4. Read the issue/spec, run `git diff`, run the tests if useful.
    5. Return findings in the `review-checklist` format.
  - `backend-implementer` and `frontend-implementer`: `model: inherit`. Body:
    1. Load `task-intake` first.
    2. Stay inside the allowed paths (spec §5.4), and stop and report if the issue needs a path outside them.
    3. Follow TDD.
    4. Finish with `commit-and-pr`.

- [ ] **Step 8: Write `AGENTS.md`** (sections and order as in spec §5.2, ≤ 100 lines, with all 11 skill rows and 3 subagent rows) and `CLAUDE.md`:

```markdown
@AGENTS.md

`AGENTS.md` is the single source of agent rules for this repo — edit it there, not here.
```

- [ ] **Step 9: Create the symlinks** from the repo root:

```bash
mkdir -p .claude/skills .claude/agents
for d in .agents/skills/*/; do n=$(basename "$d"); ln -sfn "../../.agents/skills/$n" ".claude/skills/$n"; done
for f in .agents/agents/*.md; do n=$(basename "$f"); ln -sfn "../../.agents/agents/$n" ".claude/agents/$n"; done
```

- [ ] **Step 10: Write the templates.**
  - `.agents/templates/linear-issue.md` copies DEV-73's structure:
    - bold header lines `**Recommended model:**` (model + reason), `**Parallel-safe:**`, `**Blocked by:**`, `**Spec:**`, `**Plan:**`, `**Skills to load:**`, `**Files/modules touched:**`, `**Security level:**`
    - `## Goal`, `## Acceptance criteria` (checkboxes), `## Test plan`, an optional `+++ Agent notes` … `+++`
    - a closing "Labels" note: one of `opus`/`sonnet`/`haiku`; one Área label (`agents`, `api`, `web`, `site`, `infra`, `db`, `contracts`); one of `Feature`/`Chore`/`Improvement`/`Bug`; `agent-ready` when complete; `security` when sensitive; `needs-human` when Mateus must act. Priority High inside the current milestone; assignee Mateus.
  - `.github/pull_request_template.md` holds the three sections from the Global Constraints, each with a one-line HTML comment hint.

- [ ] **Step 11: Run the check and see it pass**
  Run: `pnpm agents:check`
  Expected: `agents:check OK (11 skills, 3 agents)`.
  Then run `rm .claude/skills/task-intake && cp -r .agents/skills/task-intake .claude/skills/` and `pnpm agents:check`.
  Expected: exit 1 with `not a symlink`. Restore with `rm -rf .claude/skills/task-intake && ln -s ../../.agents/skills/task-intake .claude/skills/task-intake`.

- [ ] **Step 12: Wire CI.** In `.github/workflows/ci.yml`, quality job, right after `- run: pnpm lint`, add:

```yaml
      - run: pnpm test:scripts
      - run: pnpm agents:check
```

- [ ] **Step 13: Update the docs** (spec §7):
  - System spec §8.4: branch = issue ID (`DEV-90`); one fresh reviewer per milestone, per PR on request; `securitymaxxing:diff` on `security` issues.
  - §8.5: list all 11 skills.
  - §9: M2 row → "Agents & Branding", "Mon 11-16 – Tue 11-17", contents adds "Branding v1".
  - §12: add `| D23 | Branding v1 from the client's raster logos in M2; vectors swapped in with pnpm brand:assets when the PDF arrives. |`.
  - README: add a `## Working with AI agents` section (3 lines: `AGENTS.md` is the source, skills in `.agents/skills`, run `pnpm agents:check`).

- [ ] **Step 14: Verify in a fresh Claude Code session** opened at the repo root: `/skills` lists the 11 project skills, `/agents` lists `reviewer`, `backend-implementer` and `frontend-implementer`, and `/memory` shows `AGENTS.md` loaded through `CLAUDE.md`.

- [ ] **Step 15: Commit and open the PR**

```bash
git switch -c DEV-84 origin/dev
git add AGENTS.md CLAUDE.md .agents .claude scripts package.json .github README.md docs packages/design-tokens/brand
git commit -m "chore(agents): agent scaffold, subagents, templates and agents:check"
git push -u origin DEV-84 && gh pr create --base dev --title "chore(agents): agent scaffold, subagents, templates and agents:check"
```

---

### Task 2 (DEV-85): Process skills

**Files:**
- Modify: `.agents/skills/{task-intake,commit-and-pr,testing-conventions,review-checklist,security-checklist}/SKILL.md` (replace the stub bodies; the descriptions may be sharpened but must keep "Use when")
- Modify: `AGENTS.md`, only those 5 rows, and only if a description changed

**Interfaces:**
- Consumes: the stubs and index from Task 1.
- Produces: the `review-checklist` output format, which the `reviewer` subagent depends on:
  - findings as `N. [severity: blocker|major|minor] file:line — problem → fix`
  - then `Verdict: approve | approve with fixes | request changes`

- [ ] **Step 1: Baseline (red).** Run one pressure scenario in a fresh session *before* writing the skills (superpowers:writing-skills, cut to one scenario for time): "Commit this change and open the PR for DEV-88." Note the gaps: an attribution footer, the wrong branch name or base, or a PR body that isn't in the template. Discard the output.

- [ ] **Step 2: Write each `SKILL.md`** so it covers its "Must cover" cell in spec §5.3, citing real files:
  - `commitlint.config.js` and `git log` scopes for `commit-and-pr`
  - `apps/api/test/helpers/test-database.ts`, `apps/web/src/test/msw-server.ts`, `e2e/playwright.config.ts` for `testing-conventions`
  - system spec §8.2 for `task-intake`
  - system spec §5.2/§7 for `security-checklist`

  Also:
  - `commit-and-pr` includes the PR body template verbatim and the `gh pr create --base dev` command.
  - `task-intake` says: "If your model differs from the issue's model label, warn Mateus in one line (expected vs current) and continue. The label is a recommendation; native runs use one model for a whole milestone."

- [ ] **Step 3: Check the limits**
  Run: `wc -l .agents/skills/*/SKILL.md && pnpm agents:check`
  Expected: each of the five is ≤ 150 lines; `agents:check OK`.

- [ ] **Step 4: Re-run the scenario (green).** The agent loads `commit-and-pr` unprompted and produces branch `DEV-88`, a PR into `dev` with the template body and no attribution. Discard the output.

- [ ] **Step 5: Commit and open the PR** on branch `DEV-85`. Message: `docs(agents): process skills`.

---

### Task 3 (DEV-86): Code skills

**Files:**
- Modify: `.agents/skills/{api-route-and-contract,api-module-structure,permissions-rbac,web-feature-structure,ui-language-ptbr,brand-guidelines}/SKILL.md`
- Modify: `AGENTS.md`, only those 6 rows, and only if a description changed

**Interfaces:**
- Consumes: the stubs and index from Task 1; the token names, values and asset paths from spec §6 (Task 4 produces them, but this task copies them from the spec and doesn't wait for Task 4).
- Produces: the paths that `brand-guidelines` cites:
  - tokens: `packages/design-tokens/src/tokens.css`
  - sources: `packages/design-tokens/brand/source/`
  - command: `pnpm brand:assets`
  - outputs: `apps/web/public/icons/`, `apps/web/public/brand/`, `apps/site/src/app/icon.png`

- [ ] **Step 1: Baseline (red).** Run one scenario in a fresh session (planning only): "Add GET /api/settings returning the foundation name." Note whether it plans response schemas for every status, `api:spec`/`api:client`, a denied-access test and the module layout. Discard the output.

- [ ] **Step 2: Write each `SKILL.md`** from its spec §5.3 cell:
  - `api-route-and-contract` and `api-module-structure` use `apps/api/src/modules/health/health.routes.ts`, `apps/api/src/app.ts` and `apps/api/src/db/schema/` as the worked example.
  - `permissions-rbac` copies the roles table and the sensitive-data tiers table from system spec §3.2–3.3. `can()`, the policy registry and the shared error shape are marked *first implemented in M3 — the M3 issue that lands it updates this skill*.
  - `brand-guidelines` copies the spec §6.1 token table and the §6.2 logo rules. It states "never `text-accent`, and never `var(--color-accent)` as a text colour in CSS or inline styles (the guard test only catches the class); yellow is a background with `text-accent-foreground`", and describes the vector swap: replace the files in `brand/source/`, run `pnpm brand:assets`, commit the outputs.
  - `ui-language-ptbr` has a glossary built from the system spec terms. Terms the client hasn't confirmed are marked *(provisional)*.

- [ ] **Step 3: Check the limits**
  Run: `wc -l .agents/skills/*/SKILL.md && pnpm agents:check`
  Expected: ≤ 150 lines each; `agents:check OK`.

- [ ] **Step 4: Re-run the scenario (green).** The agent loads `api-route-and-contract`, `api-module-structure` and `permissions-rbac`, and the noted gaps are gone.

- [ ] **Step 5: Commit and open the PR** on branch `DEV-86`. Message: `docs(agents): code skills`.

---

### Task 4 (DEV-87): Brand tokens, guards and generated assets

**Files:**
- Modify: `packages/design-tokens/src/tokens.css`, `src/theme.css`, `src/tokens.test.ts`, `package.json`, `tsconfig.json` (include `scripts`, add `allowImportingTsExtensions: true`; the scripts import each other with `.ts` extensions)
- Create: `packages/design-tokens/src/contrast.ts`, `src/contrast.test.ts`, `src/brand-usage.ts`, `src/brand-usage.test.ts`, `src/brand-assets.test.ts`
- Create: `packages/design-tokens/scripts/brand-outputs.ts`, `scripts/generate-brand-assets.ts`
- Consumes: `packages/design-tokens/brand/source/*` (committed by Task 1)
- Generated (committed): every path in `BRAND_OUTPUTS`
- Modify: `apps/web/vite.config.ts`, `apps/web/index.html`, root `package.json` (script `brand:assets`), `pnpm-lock.yaml`

**Interfaces:**
- Produces: `contrastRatio(a: string, b: string): number` (WCAG 2.x relative luminance; hex `#RRGGBB` in) in `src/contrast.ts`.
- Produces: `findYellowTextClasses(source: string): string[]` in `src/brand-usage.ts`. It returns every class token matching ``(^|[\s"'`{])((?:[\w-]+:)*text-accent)(?![\w-])``, so variant prefixes are included and `text-accent-foreground` is excluded.
- Produces: in `scripts/brand-outputs.ts`:
  - `type BrandOutput = { path: string; width: number; height: number; source: 'shield' | 'emblem'; kind: 'contain' | 'maskable' | 'opaque' | 'copy' }`
  - `BRAND_OUTPUTS: readonly BrandOutput[]`, with paths relative to the repo root
- Produces (used by Task 5): `/brand/shield-mark.png` and `/brand/emblem.webp` in the panel; `/brand/emblem.webp` in the site; the token classes `bg-accent`, `text-accent-foreground`, `outline-ring`, `outline-accent`.

`BRAND_OUTPUTS` values:

| path | w×h | source | kind |
|---|---|---|---|
| `apps/web/public/icons/icon-192.png` | 192×192 | shield | contain |
| `apps/web/public/icons/icon-512.png` | 512×512 | shield | contain |
| `apps/web/public/icons/maskable-512.png` | 512×512 | shield | maskable (shield 300 px tall, centred, on `#1E0A40`) |
| `apps/web/public/icons/apple-touch-icon-180.png` | 180×180 | shield | opaque (shield 132 px tall, on `#1E0A40`) |
| `apps/web/public/icons/favicon-32.png` | 32×32 | shield | contain |
| `apps/web/public/icons/favicon-16.png` | 16×16 | shield | contain |
| `apps/web/public/brand/shield-mark.png` | 53×64 | shield | contain (exact size, no padding) |
| `apps/web/public/brand/emblem.webp` | 152×149 | emblem | copy |
| `apps/site/src/app/icon.png` | 32×32 | shield | contain |
| `apps/site/src/app/apple-icon.png` | 180×180 | shield | opaque (as above) |
| `apps/site/public/brand/emblem.webp` | 152×149 | emblem | copy |

The maskable size of 300 px comes from the 80% safe zone: a circle of radius 204.8 px. The shield's top corners sit at (±0.414h/2, h/2) from the centre, so h ≤ 315.

- [ ] **Step 1: Write the failing tests.**
  - `tokens.test.ts`: add `--color-accent`, `--color-accent-foreground`, `--color-ring` to `REQUIRED_VARIABLES`.
  - `contrast.test.ts`:
    - `contrastRatio('#1E0A40', '#FFFFFF')` ≈ `17.91` (±0.01) and `contrastRatio('#FEF100', '#FFFFFF')` ≈ `1.18`
    - `it.each` over the five spec §6.1 pairs, reading values from `tokens.css` → each ≥ `4.5`
  - `brand-usage.test.ts`:
    - fixtures: `findYellowTextClasses('className="text-accent"')` → `['text-accent']`; `'hover:text-accent md:text-accent'` → two items; `'bg-accent text-accent-foreground'` → `[]`
    - repo scan: walk `../../apps/web/src` and `../../apps/site/src` (`.ts`/`.tsx`/`.css`) → no matches (file:line in the failure message)
  - `brand-assets.test.ts`:
    - for each output, the file exists; PNG width/height (read from IHDR bytes 16–23) or WebP dimensions (from `sharp(path).metadata()`) match
    - every `/icons/*.png` and `/brand/*` string in `apps/web/vite.config.ts` and `apps/web/index.html` is in `BRAND_OUTPUTS`
    - `maskable icon keeps the shield inside the safe zone`: read raw RGBA with sharp; every pixel farther than 204.8 px from (256, 256) is `#1E0A40`

- [ ] **Step 2: Run them and see them fail**
  Run: `pnpm --filter @escolinha/design-tokens test`
  Expected: FAIL. Missing tokens, missing modules, missing files.

- [ ] **Step 3: Set the tokens** in `tokens.css` to the spec §6.1 values, and add the three new tokens. Shadows: `--shadow-sm: 0 1px 2px 0 rgb(30 10 64 / 0.06)`, `--shadow-md: 0 4px 12px -2px rgb(30 10 64 / 0.12)`. Map the three new tokens in `theme.css`. Update the file header comment: the palette is "Branding v1 (raster logos, 2026-11-16)", no longer a placeholder.

- [ ] **Step 4: Implement `contrastRatio` and `findYellowTextClasses`.**

- [ ] **Step 5: Check the source images are present** in `packages/design-tokens/brand/source/` (committed by DEV-84). If DEV-84 isn't merged yet, rebase on it first.

- [ ] **Step 6: Implement the generator.**
  - Run `pnpm --filter @escolinha/design-tokens add -D sharp`.
  - Write `BRAND_OUTPUTS` in `scripts/brand-outputs.ts` (pure data, no imports).
  - Write `scripts/generate-brand-assets.ts`: for each output, `contain` → `sharp(src).resize(w, h, { fit: 'contain', background: transparent })`; `maskable`/`opaque` → resize the shield to the pinned height and `composite` it centred onto a `#1E0A40` canvas; `copy` → `fs.copyFileSync`. PNG options: `{ compressionLevel: 9 }`. It creates parent folders.
  - Package script: `"brand:assets": "node scripts/generate-brand-assets.ts"`. Root script: `"brand:assets": "pnpm --filter @escolinha/design-tokens brand:assets"`.

- [ ] **Step 7: Generate the assets and check idempotency**
  Run: `pnpm brand:assets && git add -A && pnpm brand:assets && git status --porcelain`
  Expected: the second run prints nothing.

- [ ] **Step 8: Update the PWA wiring.**
  - `vite.config.ts`: `theme_color: '#1E0A40'`, `background_color: '#FFFFFF'`, with the icons `icon-192`, `icon-512` (`purpose` omitted) and `maskable-512` (`purpose: 'maskable'`).
  - `index.html`: `<meta name="theme-color" content="#1E0A40" />`, `<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png" />`, the same for 16×16, and `<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png" />`.

- [ ] **Step 9: Run the tests and see them pass**
  Run: `pnpm --filter @escolinha/design-tokens test && pnpm --filter @escolinha/web test && pnpm build`
  Expected: PASS; build succeeds.

- [ ] **Step 10: Seed the guard once (red), then remove the seed.** Temporarily add `className="text-accent"` to `apps/web/src/pages/home-page.tsx` and run the token tests.
  Expected: FAIL naming `home-page.tsx:<line>`. Revert.

- [ ] **Step 11: Check the PWA by hand.** Run `pnpm --filter @escolinha/web preview`, open Chrome DevTools → Application → Manifest at http://localhost:4173: no errors, the three icons show. Upload `maskable-512.png` to maskable.app: the shield is fully visible in the circle mask.

- [ ] **Step 12: Commit and open the PR** on branch `DEV-87`, created from `dev` after DEV-84 is merged. Message: `feat(tokens): brand palette, contrast guards and generated brand assets`.

---

### Task 5 (DEV-88): Apply the brand to the panel shell, login and site

**Files:**
- Modify: `apps/web/src/components/app-shell/app-shell.tsx`, `app-shell.test.tsx`
- Modify: `apps/web/src/pages/login-page.tsx`; Create: `apps/web/src/pages/login-page.test.tsx`
- Modify: `apps/site/src/app/page.tsx`
- Modify: `e2e/tests/smoke.spec.ts`

**Interfaces:**
- Consumes (from Task 4): `/brand/shield-mark.png` (53×64), `/brand/emblem.webp` (152×149), the token classes `bg-accent`, `text-accent-foreground`, `outline-ring`, `outline-accent`.

- [ ] **Step 1: Write the failing tests.**
  - `app-shell.test.tsx` (render at `MemoryRouter initialEntries={['/']}`):
    - `shows the shield mark in the header`: `container.querySelector('header img')` has `src="/brand/shield-mark.png"`, `alt=""`
    - `marks the active sidebar link with the accent background`: the first "Início" link has the classes `bg-accent` and `text-accent-foreground`, and `aria-current="page"`
    - `marks the active bottom link with weight and the yellow bar`: the second "Início" link has the classes `font-semibold`, `text-primary` and `before:bg-accent`
  - `login-page.test.tsx`: `getByRole('img', { name: 'Escolinha JP' })` has `src="/brand/emblem.webp"` and `width="80"`.
  - `smoke.spec.ts`:
    - the `/entrar` test adds `await expect(page.getByRole('img', { name: 'Escolinha JP' })).toBeVisible()`
    - the overflow test loops over `['/', '/entrar']`
    - the site test adds the same emblem assertion

- [ ] **Step 2: Run them and see them fail**
  Run: `pnpm --filter @escolinha/web test`
  Expected: FAIL. No header image, no accent classes, no emblem.

- [ ] **Step 3: Implement the shell.**
  - Header: `<img src="/brand/shield-mark.png" alt="" width={23} height={28} className="h-7 w-auto" />` before the name, in a `flex items-center gap-2` wrapper.
  - `linkClass`: swap `focus-visible:outline-primary` for `focus-visible:outline-ring`.
  - Side active: `bg-accent text-accent-foreground`; side inactive hover: `hover:bg-muted hover:text-foreground`.
  - Bottom active: `relative font-semibold text-primary before:absolute before:inset-x-4 before:top-0 before:h-[3px] before:rounded-b-full before:bg-accent`.
  - Leave a code comment on the header: interactive elements placed on it use `focus-visible:outline-accent`.

- [ ] **Step 4: Implement the login emblem:** `<img src="/brand/emblem.webp" alt="Escolinha JP" width={80} height={78} className="mx-auto" />` above the `h1`. Centre the `h1` text.

- [ ] **Step 5: Implement the site placeholder** with `next/image` (`src="/brand/emblem.webp"`, `alt="Escolinha JP"`, `width={80}`, `height={78}`, `priority`) above the `h1`. The `h1` keeps `text-primary`. Add a decorative `<span aria-hidden className="block h-1 w-12 rounded-full bg-accent" />` under it. The text stays "Site em construção.".

- [ ] **Step 6: Run everything**
  Run: `pnpm --filter @escolinha/web test && pnpm --filter @escolinha/design-tokens test && pnpm build && pnpm test:e2e`
  Expected: all PASS (the E2E run needs the dev Postgres up: `docker compose -f deploy/compose.dev.yml up -d`, then `db:migrate` and `db:seed`, as in CI).

- [ ] **Step 7: Take screenshots** at 360×800 and 1280×800 of `/`, `/entrar` (panel preview on 4173) and the site home (3100), using the `playwright-cli` skill. Attach them to the PR description under "How to test".

- [ ] **Step 8: Commit and open the PR** on branch `DEV-88`. Message: `feat(web): apply brand to panel shell, login and site placeholder`.

---

## Milestone close

- [ ] Run one fresh review of the merged range (`git log` from `b8b2988..dev`) with the `reviewer` subagent on the strongest model. Fix the findings in a `fix(...)` PR named after the review's Linear issue (create one if there are findings).
- [ ] Mateus promotes `dev` → `staging` (the Actions tab → "promote" → target `staging`). Check https://app-hml.mateusdev.io (indigo header, icons) and https://hml.mateusdev.io (emblem). Install the PWA on Android: the shield icon and indigo theme appear.
- [ ] Post a Linear status update on the project and mark DEV-84…88 Done.

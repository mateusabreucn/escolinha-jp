---
name: review-checklist
description: Use when reviewing a PR or a milestone range: the checklist every change is held to and the ranked findings format (severity, file:line, verdict).
---

# Review checklist

Reviews happen once per milestone (the whole range, before promotion to staging) and for a single
PR when Mateus asks. The reviewer is read-only: it reports, the implementer fixes.

## Before reading the diff

Read what the change was supposed to do: the Linear issues' acceptance criteria, the milestone spec
and the plan. If the plan has a "Review Focus" section, check each line of it on purpose.

## Checklist

**Does it do the job**

- Every acceptance criterion is met, and nothing outside the issue's scope was added.
- Behaviour matches the spec. Where the spec is silent, the behaviour is what a reasonable user
  expects (empty input, long text, zero rows, a second click).

**Tests**

- Tests exist for each criterion, assert real behaviour, and would fail if the code were wrong.
- Every protected route has a denied-access test. Routes with input have an invalid-input test.
- No skipped tests, no fixed sleeps, no test that only checks a mock was called.

**API and data**

- Every route declares Zod schemas for its inputs and each response status. No field leaves the
  server that isn't in the response schema.
- `packages/api-client` was regenerated, not hand-edited (`pnpm api:check` passes).
- Permission checks sit in the service layer. The front end is never the only guard.
- Migrations are additive and safe on existing data. One schema change per PR.
- Sensitive values (health, socioeconomic, passwords, tokens) are not logged and not in audit diffs.

**UI**

- All visible text is Brazilian Portuguese, including errors, empty states and `aria-label`s.
- Works at 360 px with no horizontal scroll. Touch targets are at least 44 px (`min-h-11`).
- Loading, empty and error states exist for anything that loads data.
- Keyboard focus is visible. Images have `alt`. Form fields have labels.
- Brand rules hold: no yellow text, yellow backgrounds carry indigo text, logos not distorted.

**Code**

- Follows the module and feature layouts (`api-module-structure`, `web-feature-structure`).
- English identifiers and enum values. No dead code, no commented-out code, no stray `console.log`.
- No secrets, tokens or real personal data in code, tests, fixtures or logs.

**Process**

- Branch is the issue ID. PR targets `dev`. Conventional title. No AI attribution.
- CI is green: `quality`, `integration`, `e2e`, `security`.

For issues labelled `security`, also apply `security-checklist`.

## Output format

Report only problems. Rank by severity, most severe first, numbered:

```
1. [blocker] apps/api/src/modules/athletes/athletes.service.ts:42 — coaches can read
   socioeconomic data: the tier check is missing → call can(user, 'read', socioeconomic) before
   the query and add a denied-access test.
2. [major] apps/web/src/features/athletes/athlete-list.tsx:17 — no empty state → show
   "Nenhum atleta encontrado." when the list is empty.
3. [minor] ...

Verdict: request changes
```

- **blocker:** wrong behaviour, data exposure, data loss, a broken build, or a missing permission
  check. Must be fixed before merge or promotion.
- **major:** an acceptance criterion not met, a missing required test, an accessibility or pt-BR
  failure a user will hit. Fix before promotion.
- **minor:** naming, small duplication, polish. The implementer may defer it.

Each finding: `[severity] file:line — problem → fix`. State what you verified; mark anything you
could not verify as a question at the end. No praise, no list of things that are fine.

Last line, exactly one of: `Verdict: approve`, `Verdict: approve with fixes` (only minors, or
majors with obvious fixes), `Verdict: request changes` (any blocker).

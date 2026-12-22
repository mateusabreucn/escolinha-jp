# Linear issue template

Every Escolinha JP issue is a self-contained work order. Copy the block below into the issue
description and fill every line. Title: short and imperative, in English.

```markdown
**Recommended model:** <Opus 5.6 | Sonnet 5.6 | Haiku 5.5> (effort: <low | medium | high>) — <one-line reason>
**Parallel-safe:** <yes — which paths it stays in | no — why>
**Blocked by:** <DEV-NN, … | —>
**Spec:** <spec name and section, e.g. M3 spec §2.1>
**Plan:** `docs/superpowers/plans/<file>.md` — Task <N>
**Skills to load:** <explicit list, e.g. superpowers:test-driven-development, api-route-and-contract>
**Files/modules touched:** <paths or globs>
**Security level:** <normal | sensitive>

## Goal

<One or two sentences: what is true for the user or the system when this is done.>

## Acceptance criteria

- [ ] <Checkable outcome>
- [ ] <Checkable outcome>

## Test plan

<Which tests are written first, and any manual check.>

+++ Agent notes

<Optional: long implementation detail, file lists or logs for the agent.>

+++
```

## Fields

- **Recommended model:** Opus for permissions, security and complex domain logic; Sonnet for
  features with a clear scope; Haiku for mechanical work. The effort is the reasoning level to run
  that model at: higher for harder work. It is a recommendation: a session on another model warns
  and continues. When an issue states no effort, use `medium`. When delegating, always pass both
  model and effort explicitly. "Sonnet 5.5" or "Opus 5.5" written in an older issue runs on 5.6.
- **Security level:** `sensitive` adds the `security` label, which triggers `security-checklist`
  and the `security-diff` skill before merge.
- Follow-up issues from a review may replace Spec/Plan with `**Source:** <review and finding>` and
  add a `## Problem` section before the acceptance criteria.

## Labels and fields

- One **Modelo** label: `opus`, `sonnet` or `haiku` (matches "Recommended model").
- One **Área** label: `agents`, `api`, `web`, `site`, `infra`, `db`, `contracts` or `report-pdf`.
- One type label: `Feature`, `Chore`, `Improvement` or `Bug`.
- `agent-ready` when the issue is complete enough to execute without questions.
- `security` when the security level is sensitive.
- `needs-human` when Mateus must decide or act (accounts, DNS, VPS).
- Project "Escolinha JP", the milestone it belongs to, priority High inside the current milestone,
  assignee Mateus. Set "blocked by" relations to match the header line.

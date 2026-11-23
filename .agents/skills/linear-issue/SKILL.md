---
name: linear-issue
description: Use when creating or updating a Linear issue for Escolinha JP (DEV-NN), including follow-ups from a review, a bug found mid-task, or work Mateus asks for in chat: the required template, labels, milestone, relations and what needs his approval.
---

# Linear issue

Every issue is a work order another agent executes without asking questions. Each one has the same
shape, whichever chat creates it. The shape is `.agents/templates/linear-issue.md`: **read it
before writing the issue**. It defines every header line, section and label.

## Creating an issue

1. **Check for duplicates.** Search the "Escolinha JP" project for the same work (`list_issues`
   with a `query`). If one exists, update it instead.
2. **Size it as one PR.** One issue = one branch = one small PR into `dev`. Split work that needs
   two PRs into two issues, with a "blocked by" relation between them.
3. **Write the description from the template**, all of it:
   - Every header line is present. A line that does not apply says `—`. Never drop a line.
   - `## Goal`, `## Acceptance criteria` (checkboxes, each one checkable by a test or a stated
     manual check) and `## Test plan`.
   - Long detail goes in the `+++ Agent notes` block at the end.
4. **Set the fields** (the template's "Labels and fields" section):

   | Field     | Value                                                                                        |
   | --------- | -------------------------------------------------------------------------------------------- |
   | Team      | `DEV`                                                                                        |
   | Project   | `Escolinha JP`                                                                               |
   | Milestone | The milestone the work belongs to (the current one for follow-ups)                           |
   | Labels    | One model, one area, one type, plus `agent-ready`, `security`, `needs-human` when they apply |
   | Priority  | High inside the current milestone                                                            |
   | Assignee  | Mateus (`me`)                                                                                |
   | Relations | `blockedBy` matches the "Blocked by" header line                                             |
   | Status    | Backlog                                                                                      |

5. **Pick the milestone** with `list_milestones` on the project. The current milestone is the
   lowest one that is not complete. Work for "later" goes in the milestone whose scope it fits (see
   the system spec's milestone table); if none clearly fits, ask Mateus, naming the one you
   recommend.
6. **Title:** English, imperative, short ("Self-host Barlow in the panel and the site").

## Issues without a spec or plan

Follow-ups from a review, bugs found mid-task and requests Mateus makes in chat have no spec section
or plan task. For them:

- Replace the `Spec:` and `Plan:` lines with `**Source:** <who asked or which review, date, and why>`.
- Add a `## Problem` section before the acceptance criteria: what is wrong or missing today.
- Everything else stays: header lines, labels, fields, Goal, Acceptance criteria, Test plan.

## Updating an issue

- Edit with `patch`, so the header and sections stay intact.
- Status flow: Backlog → In Progress (`task-intake`) → In Review (PR opened, `commit-and-pr`) →
  Done (after Mateus merges).
- Changing scope? Update the acceptance criteria too, not only the title.

## Needs Mateus's approval first

Creating issues and moving your own issue's status do not. These do: renaming a milestone,
changing a milestone's description or target date, deleting or cancelling an issue, and moving
issues between milestones. Ask in one line, with your recommendation.

## Linear pitfalls

- **Never write `#NN` for a pull request.** Linear links it to a PR in another repository. Write
  the full GitHub URL, or "PR 24".
- **Ignore Linear's suggested branch name** (`mateusabreucn/dev-93-...`). The branch is exactly the
  issue ID: `DEV-93`.

## Before you save: self-check

- [ ] Header lines all present, in the template's order
- [ ] Goal, Acceptance criteria (checkboxes), Test plan; Problem and Source for ad-hoc issues
- [ ] Labels: model + area + type + `agent-ready` (+ `security` / `needs-human`)
- [ ] Project, milestone, priority High, assignee Mateus, blocked-by relations
- [ ] No `#NN` references

---
name: task-intake
description: Use when starting work on any Linear issue (DEV-NN): reads the full issue, checks the model label and blockers, loads only the listed skills, creates the branch and turns the acceptance criteria into a test list.
---

# Task intake

Every Escolinha JP issue is a work order written to be executed without questions. This is the
first thing you do with one, before reading code.

## Steps

1. **Read the whole issue**: header lines, Goal, Acceptance criteria, Test plan, Agent notes, and
   the comments. Then read the spec section and the plan task the header points to. If the Linear
   issue cannot be read, stop and say so.
2. **Check the model.** If your model differs from the issue's model label (`opus`, `sonnet`,
   `haiku`), warn Mateus in one line (expected vs current) and continue. The label is a
   recommendation; native runs use one model for a whole milestone. "Recommended model: Sonnet"
   means the Sonnet row of `.agents/models.md` for the tool in use (Haiku and Opus the same way).
   A different model only warns, as this step already says.
3. **Check blockers.** Every issue in "Blocked by" must be Done or merged into `dev`. If one is not,
   stop and say which. Exception: Mateus told you to stack the work on the blocker's branch.
4. **Load the skills** in "Skills to load", and only those. Load another project skill later only
   when its "use when" in `AGENTS.md` clearly matches what you are doing.
5. **Check your paths.** "Files/modules touched" is your scope. If the work needs a file outside
   it, say so before editing. In a parallel run, never touch files another agent owns.
6. **Create the branch**, named exactly after the issue ID, from the latest `dev`:

   ```bash
   git fetch origin
   git switch -c DEV-NN origin/dev
   ```

7. **Move the issue to "In Progress"** in Linear.
8. **Restate the acceptance criteria as a test list**: one or more named tests per criterion, in
   the order you will write them. A criterion with no test needs a stated manual check. This list
   is your plan; write the first failing test next (`superpowers:test-driven-development`).

## When to stop and ask

- The Linear issue cannot be read. Stop and say so.
- An acceptance criterion contradicts the spec, or two criteria contradict each other.
- The issue needs a decision only Mateus or the client can make (labels `needs-human`, or anything
  about accounts, DNS, the VPS, real data).
- "Security level: sensitive" and the issue lacks the `security` label, or the reverse.

Ask one specific question with your recommended answer. Don't ask what the issue, the spec or the
code already answers.

## When the issue is done

- Every acceptance criterion has a passing test or a completed manual check.
- Finish with the `commit-and-pr` skill, then move the issue to "In Review" and link the PR.
- Mateus merges. Never merge your own PR.

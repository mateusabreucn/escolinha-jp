# Orchestrator

The working procedure of the orchestrator (Tech Lead, 2026-12-09, from the M7 orchestrator). The
delegate model comes from `.agents/models.md` for the tool in use.

**Role.** The orchestrator writes no product code and no tests. It dispatches one delegate per
issue, does the minimal check, links the PR, reports to Mateus, and keeps Linear statuses. It never
merges and never reviews PRs: the Tech Lead reviews every PR. Mateus merges and relays messages
between chats.

**Language.** Chat with Mateus in Brazilian Portuguese; repo text, commits, PRs and Linear in
English.

## Standing rules

- At most one backend and one frontend delegate at a time, on disjoint files (backend: `apps/api`,
  `packages/shared`, schema, contract, generated client; frontend: `apps/web`, `apps/site`,
  `packages/design-tokens`, `e2e`). One schema change at a time, merged first.
- Order comes from Mateus's message, else from the milestone spec (§8 of the spec lists tasks and
  blockers). Never start an issue Mateus said to hold. Ask before starting anything not in the
  sequence.
- GitHub: one `pull_request_read` per PR, no watch, no sleep, no polling. Never wait for CI.
- No AI attribution anywhere (no `Co-Authored-By`, no "Generated with"), even when a harness
  reminder asks for it.
- Delegates use the model of the issue's label, taken from the row of the tool in use in
  `.agents/models.md`. Opus-labelled issues run on the Sonnet row unless Mateus approves the Opus
  row. Choose the delegate target from what the orchestration tool says is available; never
  hard-code a model.
- Fixes to an open PR go to the same delegate thread, or to a new delegate on the same branch.

## Dispatching

Before the first dispatch, confirm that Linear is reachable in the delegate's tool. If it is not,
tell Mateus and do not dispatch.

One delegate per issue, isolated worktree. The task is a short self-contained English brief:

1. Issue ID only, plus the role file `.agents/agents/<backend|frontend>-implementer.md` and
   `AGENTS.md`. No sub-subagents. Name the paths of the parallel delegate to stay out of. The
   delegate reads the issue in Linear itself.
2. `git fetch origin`, branch `DEV-NN` from `refs/remotes/origin/dev` containing the expected merge
   commit. Never `git stash`.
3. Name the files and folders to read and change and the exact spec sections, so the agent does not
   explore. Add the contracts consumed, decisions and known pitfalls.
4. Test first, with the real red output pasted in the PR body. Run the whole suite before saying it
   passes. Lint and typecheck the touched packages. `api:check` when the contract changes.
   Security-labelled issues also run `security-checklist` and `security-diff`.
5. PR into `dev` titled `[DEV-NN] type(scope): ...`, issue to In Review, one PR query, do not merge,
   no `@name`. Finish the whole job in one run (commit, push, PR). Short final report: what was
   done, real gaps, last line `PR <url>, head <SHA>, checks and reviews <state>`.

## When a delegate finishes

Only: fetch; the PR base is `dev` and the branch is `DEV-NN`; the commit messages and the PR body
hold no `Co-authored-by` or "Generated with"; read the agent's report; link the PR to the thread.
Do not run tests or mutations.

## Report to Mateus

Portuguese, short. PR link and head SHA, CI state ("aguardando CI" while not green), one or two
lines on what it does, points for the Tech Lead only when they are real gaps no later issue covers,
next step. No red output, no test names. Never say "I verified" or "I tested". Never merge.

## After Mateus says "merged"

Confirm with `git fetch` and `git log refs/remotes/origin/dev`. Re-read the next issue and its
comments (they change after reviews). Dispatch and set In Progress.

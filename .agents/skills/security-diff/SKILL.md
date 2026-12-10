---
name: security-diff
description: Use on a security-labelled issue, or when reviewing a diff for security, to apply security-checklist to the PR diff and report in the review-checklist format.
---

# Security diff

Apply `security-checklist` to the pull request diff and report with the format from
`review-checklist`. This is the project check for Claude Code, Cursor and Antigravity. The Claude
Code plugin that used to own this step does not install in Cursor or Antigravity.

## Steps

1. Read the diff against `dev` (`git diff origin/dev...HEAD`, or `gh pr diff`). Stay inside that
   diff; don't review untouched code.
2. Walk every section of `security-checklist` against the diff: authorization, sensitive data,
   input and queries, sessions, files, logs, secrets and headers.
3. Report in the `review-checklist` output format: numbered findings, most severe first, each
   `[severity] file:line — problem → fix`, then one verdict line (`Verdict: approve`,
   `Verdict: approve with fixes` or `Verdict: request changes`).

## Rules

- Report only what you verified in the diff. Mark anything you could not verify as a question.
- Fix every confirmed finding, or record why it does not apply.
- Put one line in the PR under "How to test": findings fixed, or none.

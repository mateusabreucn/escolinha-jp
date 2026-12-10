# Providers

What Claude Code, Cursor and Antigravity read in this repo, how to confirm it, and how to install
plugins and connect GitHub and Linear.

`.agents/` is the only copy. `.claude/` holds relative symlinks into it. `.cursor/agents` is a
relative symlink to `../.agents/agents`. No skill or rule file is copied. A check that is still
open says **to confirm**.

## Rules

| Tool        | What it reads                                                                                                        | How to confirm                                                                                                                                                   |
| ----------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cursor      | Root `AGENTS.md` and subfolders. Project rules in `.cursor/rules` would be `.mdc` files; this repo adds none.        | Ask it to quote the "No AI attribution" rule.                                                                                                                    |
| Antigravity | Root `AGENTS.md` or `GEMINI.md`, plus `.agents/AGENTS.md` and `.agents/rules/*.md` (added together, 24 KB per file). | **To confirm:** ask it to quote the "No AI attribution" rule. `AGENTS.md` stays under 24 KB. Do not add `GEMINI.md` or `.agents/rules/` unless that check fails. |
| Claude Code | Root `CLAUDE.md`, which points at `AGENTS.md`.                                                                       | The file is the one-line pointer to `AGENTS.md`.                                                                                                                 |

## Skills

Project skills are the folders in `.agents/skills/`, one `SKILL.md` each, sitting directly inside
`skills/`. Cursor reads `.agents/skills/` and `.claude/skills/`. Antigravity reads
`.agents/skills/`. No extra skill symlink is added for a tool that already reads those folders.

Antigravity listing `task-intake` is **to confirm**.

`security-diff` is a project skill. It is the diff review used where the Claude Code plugin below
does not install.

## Subagents

| Tool        | Folder                                                                                                          | How to confirm                                                                                         |
| ----------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Cursor      | `.cursor/agents` → `../.agents/agents` (editor, CLI and cloud). `.claude/agents/` is the compatibility symlink. | **To confirm:** run `reviewer`, `backend-implementer` and `frontend-implementer` once each, read-only. |
| Antigravity | `.agents/agents/<name>.md`.                                                                                     | **To confirm:** the same three read-only runs.                                                         |
| Claude Code | `.claude/agents/*.md` symlinks.                                                                                 | **To confirm:** the same three read-only runs. The launcher picks the model (`model:` is not set).     |

`reviewer.md` sets `readonly: true` (Cursor) and `disallowedTools: Edit, Write, NotebookEdit`
(Claude Code). Whether Antigravity accepts those two fields is to confirm; see the note in
`reviewer.md`.

## Plugin skills

A plugin skill name is `namespace:skill`, hyphens allowed, compared as a whole name.
`pnpm agents:check` fails when one is used under `.agents/skills`, `.agents/agents` or
`.agents/templates` and is missing from the table, or when the table lists it more than once.
Each name below appears once.

| Name                                  | Where it comes from                                                                                                                                                                                                                                                         |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `superpowers:test-driven-development` | Superpowers. Cursor: `/add-plugin superpowers`, then `.cursor/settings.json` with `plugins.superpowers.enabled`. Antigravity: `agy plugin install https://github.com/obra/superpowers`. Claude Code: the same plugin. The repo keeps this name; it does not copy the skill. |

Check: ask the tool to list or load that skill. If a delegated or subagent session cannot see it,
follow the test-first steps in `task-intake` and `testing-conventions`. Do not copy the plugin
skill into the repo. Whether a delegated Antigravity session sees it is **to confirm**.

`securitymaxxing` installs in Claude Code with `/plugin install securitymaxxing`. It does not
install in Cursor or Antigravity. Those tools run the project skill `security-diff`.
`security-checklist`, the issue template and `reviewer` point at `security-diff`.

## Cursor plugin setting

`.cursor/settings.json` enables Superpowers for worktrees and delegates:

```json
{ "plugins": { "superpowers": { "enabled": true } } }
```

## Antigravity plugins

`modern-web-guidance-plugin` is disabled (its skills are `modern-web-guidance` and
`chrome-extensions`). Leave SecureCoder off as well. `AGENTS.md` already forbids both, including
when a skill description says it is mandatory.

## GitHub and Linear

GitHub: `gh`. No gateway thread.

Linear is not connected in Cursor until the Linear plugin is authenticated. Mateus applies the
steps outside the repo. Do not edit files in the home folder from an issue.

- Cursor: add `"linear": { "url": "https://mcp.linear.app/mcp" }` under `mcpServers` in
  `~/.cursor/mcp.json` and log in when the browser opens.
- Antigravity: add `"linear": { "serverUrl": "https://mcp.linear.app/mcp" }` in the MCP config
  opened from the app (the documented global file is `~/.gemini/config/mcp_config.json`; an older
  `~/.gemini/antigravity/mcp_config.json` also exists). Then Customizations → MCP Servers →
  Authenticate.
- Enable only: get an issue, list issues, list comments, save an issue, save a comment.
  Antigravity: `enabledTools`. Cursor: switch the others off in the MCP panel.

Check: open one issue from inside the tool and read a comment. The implementer reads the issue
itself (`task-intake`); the orchestrator passes only the issue ID.

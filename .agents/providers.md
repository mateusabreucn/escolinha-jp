# Providers

What Claude Code, Cursor and Antigravity read in this repo, and how to confirm it. Facts below were
checked on 2026-12-09. Where a check could not be run inside the tool, it says **to confirm**.

`.agents/` is the only copy. `.claude/` holds relative symlinks into it. Cursor's subagent folder
is one more relative symlink. No skill or rule file is copied.

## Rules

| Tool        | What it reads                                                                                                        | Check on 2026-12-09                                                                                                                                                                                                                                                  |
| ----------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cursor      | Root `AGENTS.md` (and subfolders). Project rules in `.cursor/rules` are `.mdc` files; this repo adds none.           | This delegated Cursor session loaded `AGENTS.md`, including "No AI attribution. No `Co-Authored-By` trailer, no Generated with footer, anywhere."                                                                                                                    |
| Antigravity | Root `AGENTS.md` or `GEMINI.md`, plus `.agents/AGENTS.md` and `.agents/rules/*.md` (added together, 24 KB per file). | **To confirm** inside an Antigravity session: ask it to quote the "No AI attribution" rule. `AGENTS.md` is about 7 KB, under 24 KB. No `GEMINI.md` and no `.agents/rules/` were added, because the docs say root `AGENTS.md` is enough and this check is still open. |
| Claude Code | `CLAUDE.md` at the root, which points at `AGENTS.md`.                                                                | Unchanged. The file is still the one-line pointer.                                                                                                                                                                                                                   |

Do not add `.cursor/rules` or `GEMINI.md` unless the Antigravity quote check fails.

## Skills

Project skills are the folders in `.agents/skills/` (one `SKILL.md` each). Cursor reads
`.agents/skills/` and `.claude/skills/`; Antigravity reads `.agents/skills/` (a skill folder must
sit directly inside `skills/`). This Cursor session listed all 12 existing project skills
(`api-module-structure`, `api-route-and-contract`, `brand-guidelines`, `commit-and-pr`,
`linear-issue`, `permissions-rbac`, `review-checklist`, `security-checklist`, `task-intake`,
`testing-conventions`, `ui-language-ptbr`, `web-feature-structure`) from the `.claude/skills`
symlinks. No extra skill symlink was added for either tool.

`security-diff` is a new project skill (see Plugin skills). Antigravity's own listing of the 12 is
**to confirm**: `agy` has no "list project skills" command. Ask it to name `task-intake`.

## Subagents

| Tool        | Folder                                                                                                                                | Check on 2026-12-09                                                                                                                                                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cursor      | `.cursor/agents` → `../.agents/agents` (editor, CLI and cloud). `.claude/agents/` is the compatibility copy, also a relative symlink. | **To confirm** by running `reviewer`, `backend-implementer` and `frontend-implementer` once each, read-only ("quote the No AI attribution rule; do not edit"). This session was told not to start nested agents, so it did not launch them. |
| Antigravity | `.agents/agents/<name>.md`, read as it is.                                                                                            | `agy agents` in this repo exited 0 and printed no names, so a read-only run of each of the three is **to confirm**. The files are in the folder the docs name.                                                                              |
| Claude Code | `.claude/agents/*.md` symlinks.                                                                                                       | The three files stay linked. `model:` was removed so Claude uses the model the launcher picks. **To confirm** one read-only run of each in Claude Code.                                                                                     |

Frontmatter is one file per subagent. `model:` is removed from all three so the launcher picks the
row in `.agents/models.md`. `tools:` was removed from `reviewer.md`: Antigravity documents `tools`,
Cursor's subagent docs do not, so the field is not shared. The body of `reviewer.md` says the
subagent is read-only.

## Plugin skills

Each name below appears once. A plugin skill name is `namespace:skill` whose namespace is at least
8 letters. `pnpm agents:check` fails if one of those names is used under `.agents/skills`,
`.agents/agents` or `.agents/templates` and is missing here, or if it is listed more than once.

| Name                                  | Where it comes from                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `superpowers:test-driven-development` | Superpowers plugin. Cursor: `/add-plugin superpowers` (already installed; `.cursor/settings.json` has `plugins.superpowers.enabled`). Antigravity: `agy plugin install https://github.com/obra/superpowers` (already installed; `agy plugin list` shows `superpowers` enabled, including the skill `test-driven-development`). Claude Code: the same plugin. The repo text keeps this name; it is not copied into `.agents/`. |

`securitymaxxing` is a Claude Code plugin (`/plugin install securitymaxxing`). Its diff command does
not install in Cursor or Antigravity (no package in either plugin list; the README is Claude Code
only). This repo uses the project skill `security-diff` instead, and `security-checklist`, the issue
template and `reviewer` point at that skill.

### Delegated sessions and Superpowers

This delegated Cursor session, started before `.cursor/settings.json` was in the worktree, did not
list Superpowers skills. The committed settings file turns the plugin on for worktrees and later
delegates. Check: ask the delegate to load the Superpowers test-driven-development skill. If it still cannot
see the plugin, follow the test-first steps already in `task-intake` and `testing-conventions`
(write the failing test, watch it fail, then implement). Do not copy the plugin skill into the repo.

Antigravity: `agy plugin list` shows Superpowers enabled for the CLI user, including
`test-driven-development`. Whether a delegated Antigravity session sees that skill is **to confirm**.
Same workaround if it does not.

## Cursor plugin setting

`.cursor/settings.json` is `{"plugins":{"superpowers":{"enabled":true}}}`, copied from the main
checkout so worktrees and delegates enable Superpowers. Mateus has already installed Superpowers in
Cursor and Antigravity and connected Linear in both. This issue only records that; it does not
change the home folder.

## Antigravity plugins to leave off

Observed with `agy plugin list` on 2026-12-09: `modern-web-guidance-plugin` is still **enabled**
(skills `modern-web-guidance` and `chrome-extensions`). SecureCoder is installed for the Antigravity
IDE at `~/.gemini/antigravity-ide/plugins/Google.securecoder.securecoder` and is not in the CLI
plugin list. Mateus turns both off in Customizations → Plugins (all projects). Not confirmed off
from this machine. `AGENTS.md` tells every tool not to use them anyway.

## GitHub and Linear

GitHub: `gh`, already logged in on this machine. No gateway thread.

Linear (Mateus applies this outside the repo; do not edit files in the home folder from an issue):

- Cursor: add `"linear": { "url": "https://mcp.linear.app/mcp" }` under `mcpServers` in
  `~/.cursor/mcp.json` and log in when the browser opens.
- Antigravity: add `"linear": { "serverUrl": "https://mcp.linear.app/mcp" }` in the MCP config
  opened from the app (the documented global file is `~/.gemini/config/mcp_config.json`; an older
  `~/.gemini/antigravity/mcp_config.json` also exists). Then Customizations → MCP Servers →
  Authenticate.
- To save tokens, enable only: get an issue, list issues, list comments, save an issue, save a
  comment. Antigravity: `enabledTools`. Cursor: switch the others off in the MCP panel.

Check: open one issue (for example DEV-288) from inside each tool and read a comment. The
implementer reads the issue itself (`task-intake`); the orchestrator passes only the issue ID.

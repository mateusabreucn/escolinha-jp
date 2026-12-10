/**
 * Checks that `.agents/` (the source of project skills and subagents), the `.claude/` symlinks
 * and the AGENTS.md index agree. Run with `pnpm agents:check`. No dependencies.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MAX_SKILL_LINES = 200;

type Frontmatter = { name?: string; description?: string };

/** A one-line YAML scalar without its surrounding quotes, if any. */
function unquote(value: string): string {
  const quoted = /^(["'])(.*)\1$/.exec(value);
  return quoted ? quoted[2]!.trim() : value;
}

function readFrontmatter(content: string): Frontmatter {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1] ?? '';
  const field = (key: string) => {
    const raw = new RegExp(`^${key}:[ \\t]*(.+)$`, 'm').exec(block)?.[1]?.trim();
    return raw === undefined ? undefined : unquote(raw) || undefined;
  };
  return { name: field('name'), description: field('description') };
}

/** Names in the first column of the table rows under `## <heading>`, up to the next `## `. */
function readIndex(agentsMd: string, heading: string): string[] {
  const lines = agentsMd.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === `## ${heading}`);
  if (start === -1) return [];
  const names: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break;
    const name = /^\|\s*`([^`]+)`\s*\|/.exec(line)?.[1];
    if (name) names.push(name);
  }
  return names;
}

function checkSymlink(root: string, linkPath: string, target: string): string | undefined {
  const absolute = join(root, linkPath);
  const stat = lstatSync(absolute, { throwIfNoEntry: false });
  if (!stat) return `${linkPath} is missing: create it with \`ln -s ${target} ${linkPath}\``;
  if (!stat.isSymbolicLink()) {
    return `${linkPath} is not a symlink: replace it with a link to ${target}`;
  }
  const actual = readlinkSync(absolute);
  if (actual !== target) return `${linkPath} points to ${actual}, expected ${target}`;
  return undefined;
}

function checkIndex(kind: string, heading: string, names: string[], index: string[]): string[] {
  const errors: string[] = [];
  for (const name of names) {
    if (!index.includes(name)) {
      errors.push(`${kind} "${name}" is not listed under "## ${heading}" in AGENTS.md`);
    }
  }
  for (const name of index) {
    if (!names.includes(name)) {
      errors.push(`AGENTS.md lists ${kind} "${name}" under "## ${heading}", but it does not exist`);
    }
  }
  return errors;
}

/** Entries of a directory, without dotfiles. Empty when the directory does not exist. */
function listDirectory(path: string) {
  if (!existsSync(path)) return [];
  return readdirSync(path, { withFileTypes: true }).filter((entry) => !entry.name.startsWith('.'));
}

/** The skills (folders) and subagents (`.md` files) defined in `.agents/`, sorted by name. */
export function listAgents(root: string): { skills: string[]; agents: string[] } {
  const skills = listDirectory(join(root, '.agents', 'skills'))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const agents = listDirectory(join(root, '.agents', 'agents'))
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name.slice(0, -'.md'.length))
    .sort();
  return { skills, agents };
}

/** Anything in `.agents/<kind>` that is not a skill folder or an agent `.md` file. */
function checkStrayEntries(root: string, kind: 'skills' | 'agents', valid: string[]): string[] {
  const expected = kind === 'skills' ? 'a skill folder' : 'an agent .md file';
  return listDirectory(join(root, '.agents', kind))
    .map((entry) => entry.name)
    .filter((name) => !valid.includes(name))
    .map((name) => `.agents/${kind}/${name} is not ${expected}: move or remove it`);
}

/** Entries under `.claude/<kind>` with no source in `.agents/<kind>` (orphans and direct writes). */
function checkOrphanLinks(root: string, kind: 'skills' | 'agents', valid: string[]): string[] {
  return listDirectory(join(root, '.claude', kind))
    .map((entry) => entry.name)
    .filter((name) => !valid.includes(name))
    .map(
      (name) =>
        `.claude/${kind}/${name} has no source in .agents/${kind}: remove it, or create the source there and link to it`,
    );
}

/**
 * A plugin skill name is `namespace:skill`, hyphens allowed, taken as a whole token.
 * The character after the name cannot continue it, so `superpowers:test` is not a hit
 * inside `superpowers:test-driven-development`.
 */
const PLUGIN_SKILL =
  /(?<![\w./-])([a-z][a-z0-9]*(?:-[a-z0-9]+)*:[a-z][a-z0-9]*(?:-[a-z0-9]+)*)(?![\w-])/g;

const PART = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/**
 * Commands (`api:check`) are a short namespace with no hyphen. Breakpoints (`md:pb-4`) are
 * one or two letters. `focus-visible:*` is a class variant. Those are not plugin skill names.
 */
function isPluginSkillName(name: string): boolean {
  const parts = name.split(':');
  if (parts.length !== 2) return false;
  const namespace = parts[0]!;
  const skill = parts[1]!;
  if (!PART.test(namespace) || !PART.test(skill)) return false;
  if (namespace.length <= 2 || namespace === 'focus-visible') return false;
  return namespace.length >= 8 || namespace.includes('-') || skill.includes('-');
}

function checkDoc(root: string, name: string): string | undefined {
  return existsSync(join(root, '.agents', name)) ? undefined : `.agents/${name} is missing`;
}

/** Markdown files under a directory, without following symlinks. */
function listMarkdown(directory: string): string[] {
  if (!existsSync(directory)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...listMarkdown(path));
    else if (entry.isFile() && entry.name.endsWith('.md')) files.push(path);
  }
  return files;
}

function countWholeNames(haystack: string, name: string): number {
  const escaped = name.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
  const pattern = new RegExp(`(?<![\\w./-])${escaped}(?![\\w-])`, 'g');
  return haystack.match(pattern)?.length ?? 0;
}

/** Plugin skill names used in skills, subagents and the issue template, with the first file. */
function pluginSkillUses(root: string): Map<string, string> {
  const uses = new Map<string, string>();
  const directories = ['skills', 'agents', 'templates'].map((kind) => join(root, '.agents', kind));
  for (const file of directories.flatMap((directory) => listMarkdown(directory))) {
    const content = readFileSync(file, 'utf8');
    for (const match of content.matchAll(PLUGIN_SKILL)) {
      const name = match[1]!;
      if (!isPluginSkillName(name) || uses.has(name)) continue;
      uses.set(name, relative(root, file));
    }
  }
  return uses;
}

function checkPluginSkills(root: string): string[] {
  const providersPath = join(root, '.agents', 'providers.md');
  const providers = existsSync(providersPath) ? readFileSync(providersPath, 'utf8') : '';
  const errors: string[] = [];
  for (const [name, file] of pluginSkillUses(root)) {
    const count = countWholeNames(providers, name);
    if (count === 0) {
      errors.push(`plugin skill "${name}" used in ${file} is not listed in .agents/providers.md`);
    } else if (count > 1) {
      errors.push(
        `plugin skill "${name}" is listed ${count} times in .agents/providers.md; list it once`,
      );
    }
  }
  return errors;
}

function checkToolSymlink(root: string, rel: string, full: string): string | undefined {
  const actual = readlinkSync(full);
  if (actual.startsWith('/')) {
    return `${rel} is an absolute symlink (${actual}): point it at a relative path inside .agents/`;
  }
  const resolved = resolve(dirname(full), actual);
  const inside = relative(join(root, '.agents'), resolved);
  if (inside.startsWith('..')) {
    return `${rel} points outside .agents/ (${actual})`;
  }
  if (!existsSync(resolved)) return `${rel} is a broken symlink (${actual})`;
  return undefined;
}

/** Every symlink under `.cursor/` and `.claude/` is relative and lands inside `.agents/`. */
function checkToolSymlinks(root: string): string[] {
  const errors: string[] = [];
  const walk = (relDir: string) => {
    const absolute = join(root, relDir);
    if (!existsSync(absolute)) return;
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const rel = `${relDir}/${entry.name}`;
      const full = join(root, rel);
      if (entry.isSymbolicLink()) {
        const error = checkToolSymlink(root, rel, full);
        if (error) errors.push(error);
        continue;
      }
      if (entry.isDirectory()) walk(rel);
    }
  };
  walk('.cursor');
  walk('.claude');
  return errors;
}

export function checkAgents(root: string): string[] {
  const agentsMdPath = join(root, 'AGENTS.md');
  if (!existsSync(agentsMdPath)) return ['AGENTS.md not found'];
  const agentsMd = readFileSync(agentsMdPath, 'utf8');
  const errors: string[] = [];
  const models = checkDoc(root, 'models.md');
  const providers = checkDoc(root, 'providers.md');
  if (models) errors.push(models);
  if (providers) errors.push(providers);
  errors.push(...checkToolSymlinks(root));
  errors.push(...checkPluginSkills(root));

  const { skills, agents } = listAgents(root);
  errors.push(...checkStrayEntries(root, 'skills', skills));
  errors.push(
    ...checkStrayEntries(
      root,
      'agents',
      agents.map((name) => `${name}.md`),
    ),
  );
  errors.push(...checkOrphanLinks(root, 'skills', skills));
  errors.push(
    ...checkOrphanLinks(
      root,
      'agents',
      agents.map((name) => `${name}.md`),
    ),
  );

  for (const name of skills) {
    const source = `.agents/skills/${name}`;
    const skillFile = join(root, source, 'SKILL.md');
    if (!existsSync(skillFile)) {
      errors.push(`${source} has no SKILL.md`);
      continue;
    }
    const content = readFileSync(skillFile, 'utf8');
    const frontmatter = readFrontmatter(content);
    if (frontmatter.name !== name) {
      errors.push(
        `${source}/SKILL.md: name "${frontmatter.name ?? ''}" does not match folder "${name}"`,
      );
    }
    if (!frontmatter.description) errors.push(`${source}/SKILL.md has no description`);
    const lineCount = content.trimEnd().split(/\r?\n/).length;
    if (lineCount > MAX_SKILL_LINES) {
      errors.push(
        `${source}/SKILL.md has ${lineCount} lines, over the ${MAX_SKILL_LINES} lines cap`,
      );
    }
    const linkError = checkSymlink(root, `.claude/skills/${name}`, `../../.agents/skills/${name}`);
    if (linkError) errors.push(linkError);
  }
  errors.push(...checkIndex('skill', 'Skills', skills, readIndex(agentsMd, 'Skills')));

  for (const name of agents) {
    const source = `.agents/agents/${name}.md`;
    const frontmatter = readFrontmatter(readFileSync(join(root, source), 'utf8'));
    if (frontmatter.name !== name) {
      errors.push(`${source}: name "${frontmatter.name ?? ''}" does not match file "${name}"`);
    }
    if (!frontmatter.description) errors.push(`${source} has no description`);
    const linkError = checkSymlink(
      root,
      `.claude/agents/${name}.md`,
      `../../.agents/agents/${name}.md`,
    );
    if (linkError) errors.push(linkError);
  }
  errors.push(...checkIndex('subagent', 'Subagents', agents, readIndex(agentsMd, 'Subagents')));

  return errors;
}

const entryPoint = process.argv[1];
if (entryPoint && import.meta.url === pathToFileURL(entryPoint).href) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const errors = checkAgents(root);
  if (errors.length > 0) {
    console.error(`agents:check failed (${errors.length}):`);
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  const { skills, agents } = listAgents(root);
  console.log(`agents:check OK (${skills.length} skills, ${agents.length} agents)`);
}

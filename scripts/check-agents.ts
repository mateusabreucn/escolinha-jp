/**
 * Checks that `.agents/` (the source of project skills and subagents), the `.claude/` symlinks
 * and the AGENTS.md index agree. Run with `pnpm agents:check`. No dependencies.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX_SKILL_LINES = 200;

type Frontmatter = { name?: string; description?: string };

function readFrontmatter(content: string): Frontmatter {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1] ?? '';
  const field = (key: string) =>
    new RegExp(`^${key}:[ \\t]*(.+)$`, 'm').exec(block)?.[1]?.trim() || undefined;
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

function listDirectory(path: string) {
  return existsSync(path) ? readdirSync(path, { withFileTypes: true }) : [];
}

export function checkAgents(root: string): string[] {
  const agentsMdPath = join(root, 'AGENTS.md');
  if (!existsSync(agentsMdPath)) return ['AGENTS.md not found'];
  const agentsMd = readFileSync(agentsMdPath, 'utf8');
  const errors: string[] = [];

  const skills = listDirectory(join(root, '.agents', 'skills'))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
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

  const agents = listDirectory(join(root, '.agents', 'agents'))
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name.slice(0, -'.md'.length))
    .sort();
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
  const root = process.cwd();
  const errors = checkAgents(root);
  if (errors.length > 0) {
    console.error(`agents:check failed (${errors.length}):`);
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  const count = (path: string) => listDirectory(join(root, '.agents', path)).length;
  console.log(`agents:check OK (${count('skills')} skills, ${count('agents')} agents)`);
}

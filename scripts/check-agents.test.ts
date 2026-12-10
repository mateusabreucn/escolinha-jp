import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { checkAgents, listAgents } from './check-agents.ts';

type Link = 'ok' | 'none' | 'copy' | 'wrong';
type Entry = {
  name: string;
  frontmatterName?: string;
  description?: string | null;
  file?: boolean;
  lines?: number;
  link?: Link;
};
type RepoOptions = {
  skills?: Entry[];
  agents?: Entry[];
  indexSkills?: string[];
  indexAgents?: string[];
};

const created: string[] = [];

function write(path: string, content: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function document(entry: Entry): string {
  const description = entry.description === undefined ? 'Use when testing.' : entry.description;
  const head = [
    '---',
    `name: ${entry.frontmatterName ?? entry.name}`,
    ...(description === null ? [] : [`description: ${description}`]),
    '---',
    '',
  ];
  const body = Array.from({ length: entry.lines ?? 1 }, (_value, index) => `line ${index}`);
  return [...head, ...body].join('\n') + '\n';
}

function link(root: string, kind: 'skills' | 'agents', entry: Entry) {
  const file = kind === 'skills' ? entry.name : `${entry.name}.md`;
  const path = join(root, '.claude', kind, file);
  const mode = entry.link ?? 'ok';
  if (mode === 'none') return;
  mkdirSync(dirname(path), { recursive: true });
  if (mode === 'copy') {
    if (kind === 'skills') write(join(path, 'SKILL.md'), document(entry));
    else write(path, document(entry));
    return;
  }
  const target = mode === 'ok' ? `../../.agents/${kind}/${file}` : `../../somewhere/${file}`;
  symlinkSync(target, path);
}

function indexTable(names: string[]): string {
  return ['| Name | Use when |', '|---|---|', ...names.map((n) => `| \`${n}\` | testing |`)].join(
    '\n',
  );
}

function makeRepo(options: RepoOptions = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'check-agents-'));
  created.push(root);
  const skills = options.skills ?? [{ name: 'foo' }];
  const agents = options.agents ?? [{ name: 'reviewer' }];
  mkdirSync(join(root, '.agents', 'skills'), { recursive: true });
  mkdirSync(join(root, '.agents', 'agents'), { recursive: true });
  for (const skill of skills) {
    mkdirSync(join(root, '.agents', 'skills', skill.name), { recursive: true });
    if (skill.file !== false) {
      write(join(root, '.agents', 'skills', skill.name, 'SKILL.md'), document(skill));
    }
    link(root, 'skills', skill);
  }
  for (const agent of agents) {
    write(join(root, '.agents', 'agents', `${agent.name}.md`), document(agent));
    link(root, 'agents', agent);
  }
  write(join(root, '.agents', 'models.md'), '# Models\n');
  write(join(root, '.agents', 'providers.md'), '# Providers\n');
  write(
    join(root, 'AGENTS.md'),
    [
      '# Project',
      '',
      '## Skills',
      '',
      indexTable(options.indexSkills ?? skills.map((s) => s.name)),
      '',
      '## Subagents',
      '',
      indexTable(options.indexAgents ?? agents.map((a) => a.name)),
      '',
      '## Other',
      '',
      '| `not-a-skill` | ignored: outside the index sections |',
      '',
    ].join('\n'),
  );
  return root;
}

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('checkAgents', () => {
  it('accepts a valid layout', () => {
    expect(checkAgents(makeRepo())).toEqual([]);
  });

  it('rejects a skill folder without SKILL.md', () => {
    const errors = checkAgents(makeRepo({ skills: [{ name: 'foo', file: false }] }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('.agents/skills/foo');
    expect(errors[0]).toContain('SKILL.md');
  });

  it('rejects a frontmatter name that differs from the folder', () => {
    const errors = checkAgents(makeRepo({ skills: [{ name: 'foo', frontmatterName: 'bar' }] }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('name "bar" does not match folder "foo"');
  });

  it('rejects a skill without a description', () => {
    const errors = checkAgents(makeRepo({ skills: [{ name: 'foo', description: null }] }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('description');
  });

  it('rejects a missing .claude symlink', () => {
    const errors = checkAgents(makeRepo({ skills: [{ name: 'foo', link: 'none' }] }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('.claude/skills/foo');
  });

  it('rejects a skill that is a copy instead of a symlink', () => {
    const errors = checkAgents(makeRepo({ skills: [{ name: 'foo', link: 'copy' }] }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('.claude/skills/foo');
    expect(errors[0]).toContain('not a symlink');
  });

  it('rejects a symlink pointing elsewhere', () => {
    const errors = checkAgents(makeRepo({ skills: [{ name: 'foo', link: 'wrong' }] }));
    expect(errors.join('\n')).toContain('../../.agents/skills/foo');
    expect(errors.join('\n')).toContain('outside .agents');
  });

  it('rejects a skill missing from the AGENTS.md index', () => {
    const errors = checkAgents(makeRepo({ skills: [{ name: 'foo' }], indexSkills: [] }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('"foo"');
    expect(errors[0]).toContain('AGENTS.md');
  });

  it('rejects an index row with no skill', () => {
    const errors = checkAgents(makeRepo({ indexSkills: ['foo', 'ghost'] }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('"ghost"');
  });

  it('rejects a SKILL.md longer than 200 lines', () => {
    const errors = checkAgents(makeRepo({ skills: [{ name: 'foo', lines: 200 }] }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('200 lines');
  });

  it('applies the frontmatter, symlink and index rules to .agents/agents/*.md', () => {
    const errors = checkAgents(
      makeRepo({
        agents: [
          { name: 'reviewer', frontmatterName: 'other' },
          { name: 'builder', link: 'copy' },
          { name: 'helper', description: null },
        ],
        indexAgents: ['reviewer', 'builder'],
      }),
    );
    expect(errors).toHaveLength(4);
    expect(errors.join('\n')).toContain('name "other" does not match file "reviewer"');
    expect(errors.join('\n')).toContain('.claude/agents/builder.md is not a symlink');
    expect(errors.join('\n')).toContain('.agents/agents/helper.md has no description');
    expect(errors.join('\n')).toContain('"helper" is not listed');
  });

  it('rejects a dangling .claude symlink left after a skill was removed', () => {
    const root = makeRepo();
    symlinkSync('../../.agents/skills/gone', join(root, '.claude', 'skills', 'gone'));
    const errors = checkAgents(root);
    expect(errors.join('\n')).toContain('.claude/skills/gone');
    expect(errors.join('\n')).toContain('no source');
    expect(errors.join('\n')).toContain('broken');
  });

  it('rejects a skill written straight into .claude/skills', () => {
    const root = makeRepo();
    write(join(root, '.claude', 'skills', 'direct', 'SKILL.md'), document({ name: 'direct' }));
    const errors = checkAgents(root);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('.claude/skills/direct');
  });

  it('rejects an agent written straight into .claude/agents', () => {
    const root = makeRepo();
    write(join(root, '.claude', 'agents', 'direct.md'), document({ name: 'direct' }));
    const errors = checkAgents(root);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('.claude/agents/direct.md');
  });

  it('rejects a stray file in .agents/skills', () => {
    const root = makeRepo();
    write(join(root, '.agents', 'skills', 'NOTES.md'), 'notes');
    const errors = checkAgents(root);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('.agents/skills/NOTES.md');
  });

  it('rejects a file that is not .md in .agents/agents', () => {
    const root = makeRepo();
    write(join(root, '.agents', 'agents', 'README.txt'), 'notes');
    const errors = checkAgents(root);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('.agents/agents/README.txt');
  });
});

describe('frontmatter values', () => {
  it.each([
    ['double', '"foo"', '"Use when testing."'],
    ['single', "'foo'", "'Use when testing.'"],
  ])('accepts %s-quoted name and description', (_kind, name, description) => {
    const root = makeRepo({ skills: [{ name: 'foo', frontmatterName: name, description }] });
    expect(checkAgents(root)).toEqual([]);
  });

  it('rejects a quoted name that differs from the folder', () => {
    const errors = checkAgents(makeRepo({ skills: [{ name: 'foo', frontmatterName: '"bar"' }] }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('name "bar" does not match folder "foo"');
  });

  it('rejects an empty quoted description', () => {
    const errors = checkAgents(makeRepo({ skills: [{ name: 'foo', description: '""' }] }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('description');
  });
});

describe('command line', () => {
  it('checks the repository it lives in, whatever the working directory', () => {
    const script = fileURLToPath(new URL('./check-agents.ts', import.meta.url));
    const result = spawnSync(process.execPath, [script], { cwd: tmpdir(), encoding: 'utf8' });
    expect(result.stderr).toBe('');
    expect(result.stdout).toMatch(/^agents:check OK \(\d+ skills, \d+ agents\)/);
    expect(result.status).toBe(0);
  });
});

describe('provider layout', () => {
  it('rejects a repo without models.md and providers.md', () => {
    const root = makeRepo();
    rmSync(join(root, '.agents', 'models.md'), { force: true });
    rmSync(join(root, '.agents', 'providers.md'), { force: true });
    const errors = checkAgents(root).join('\n');
    expect(errors).toContain('.agents/models.md');
    expect(errors).toContain('.agents/providers.md');
  });

  it('rejects a broken symlink under .cursor', () => {
    const root = makeRepo();
    mkdirSync(join(root, '.cursor'), { recursive: true });
    symlinkSync('../.agents/missing-target', join(root, '.cursor', 'agents'));
    const errors = checkAgents(root).join('\n');
    expect(errors).toContain('.cursor/agents');
    expect(errors).toContain('broken');
  });

  it('rejects a plugin skill name that providers.md does not list', () => {
    const root = makeRepo();
    write(
      join(root, '.agents', 'skills', 'foo', 'SKILL.md'),
      `${document({ name: 'foo' })}\nLoad \`madeupplugin:extra-skill\`.\n`,
    );
    const errors = checkAgents(root).join('\n');
    expect(errors).toContain('madeupplugin:extra-skill');
    expect(errors).toContain('providers.md');
  });

  it.each(['feature-dev:feature-dev', 'pr-review-toolkit:review-pr', 'design:ux-copy'])(
    'rejects the unlisted plugin skill name %s',
    (name) => {
      const root = makeRepo();
      write(
        join(root, '.agents', 'skills', 'foo', 'SKILL.md'),
        `${document({ name: 'foo' })}\nLoad \`${name}\`.\n`,
      );
      const errors = checkAgents(root).join('\n');
      expect(errors).toContain(name);
      expect(errors).toContain('not listed');
    },
  );

  it('does not treat a longer plugin skill name as a listing of the shorter one', () => {
    const root = makeRepo();
    write(
      join(root, '.agents', 'providers.md'),
      '# Providers\n\n`superpowers:test-driven-development`\n',
    );
    write(
      join(root, '.agents', 'skills', 'foo', 'SKILL.md'),
      `${document({ name: 'foo' })}\nLoad \`superpowers:test\`.\n`,
    );
    const errors = checkAgents(root).join('\n');
    expect(errors).toContain('"superpowers:test"');
    expect(errors).toContain('not listed');
  });

  it('rejects a plugin skill name listed twice', () => {
    const root = makeRepo();
    write(
      join(root, '.agents', 'providers.md'),
      '# Providers\n\n`madeupplugin:extra-skill`\n`madeupplugin:extra-skill`\n',
    );
    write(
      join(root, '.agents', 'skills', 'foo', 'SKILL.md'),
      `${document({ name: 'foo' })}\nLoad \`madeupplugin:extra-skill\`.\n`,
    );
    const errors = checkAgents(root).join('\n');
    expect(errors).toContain('madeupplugin:extra-skill');
    expect(errors).toContain('listed 2 times');
  });

  it('rejects an absolute symlink under .cursor', () => {
    const root = makeRepo();
    mkdirSync(join(root, '.cursor'), { recursive: true });
    symlinkSync('/tmp/outside-agents', join(root, '.cursor', 'agents'));
    const errors = checkAgents(root).join('\n');
    expect(errors).toContain('.cursor/agents');
    expect(errors).toContain('absolute');
  });
});

describe('listAgents', () => {
  it('counts only skill folders and agent .md files', () => {
    const root = makeRepo({ skills: [{ name: 'foo' }, { name: 'bar' }] });
    write(join(root, '.agents', 'skills', 'NOTES.md'), 'notes');
    write(join(root, '.agents', 'agents', 'README.txt'), 'notes');
    expect(listAgents(root)).toEqual({ skills: ['bar', 'foo'], agents: ['reviewer'] });
  });
});

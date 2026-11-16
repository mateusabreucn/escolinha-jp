import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findYellowTextClasses } from './brand-usage.ts';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(tsx?|css)$/.test(entry.name) ? [path] : [];
  });
}

describe('findYellowTextClasses', () => {
  it('finds a plain text-accent class', () => {
    expect(findYellowTextClasses('className="text-accent"')).toEqual(['text-accent']);
  });

  it('finds text-accent behind variant prefixes', () => {
    expect(findYellowTextClasses("cn('hover:text-accent md:text-accent')")).toEqual([
      'hover:text-accent',
      'md:text-accent',
    ]);
    expect(findYellowTextClasses('`group-hover:text-accent`')).toEqual(['group-hover:text-accent']);
  });

  it('finds text-accent with an opacity modifier', () => {
    expect(findYellowTextClasses('class="text-accent/80"')).toEqual(['text-accent']);
  });

  it('allows indigo text on yellow', () => {
    expect(findYellowTextClasses('className="bg-accent text-accent-foreground"')).toEqual([]);
  });
});

describe('yellow is never used as a text colour', () => {
  it.each(['apps/web/src', 'apps/site/src'])('%s has no text-accent class', (dir) => {
    const offenders = sourceFiles(join(repoRoot, dir)).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          findYellowTextClasses(line).map(
            (found) => `${relative(repoRoot, file)}:${index + 1} uses ${found}`,
          ),
        ),
    );
    expect(offenders).toEqual([]);
  });
});

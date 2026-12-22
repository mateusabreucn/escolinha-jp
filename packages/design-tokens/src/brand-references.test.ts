import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

/** Pages that show a brand image, and the app whose `public/` folder serves it. */
const PAGES = [
  { file: 'apps/web/src/components/app-shell/app-shell.tsx', app: 'apps/web' },
  { file: 'apps/web/src/features/auth/auth-layout.tsx', app: 'apps/web' },
  { file: 'apps/site/src/app/page.tsx', app: 'apps/site' },
];

function brandPaths(file: string): string[] {
  const source = readFileSync(join(repoRoot, file), 'utf8');
  return [...source.matchAll(/["'`](\/(?:brand|icons)\/[\w./-]+)["'`]/g)].map((match) => match[1]!);
}

describe('brand images used by the pages', () => {
  it.each(PAGES.map((page) => [page.file, page] as const))(
    '%s references only files its app serves',
    (file, page) => {
      const paths = brandPaths(file);
      expect(paths.length).toBeGreaterThan(0);
      const missing = paths.filter((path) => !existsSync(join(repoRoot, page.app, 'public', path)));
      expect(missing).toEqual([]);
    },
  );
});

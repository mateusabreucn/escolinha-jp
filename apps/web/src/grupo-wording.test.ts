import { describe, expect, it } from 'vitest';

/** Every source file of the panel and of the E2E suite, as text. This file is not one of them. */
const panel = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./grupo-wording.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});
const e2e = import.meta.glob<string>('../../../e2e/{tests,support}/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const offending = (files: Record<string, string>) =>
  Object.entries(files)
    .filter(([, text]) => /turma/i.test(text))
    .map(([path]) => path);

describe('the word for a group (Mateus, 2026-12-03)', () => {
  it('is never "turma" in the panel', () => {
    expect(Object.keys(panel).length).toBeGreaterThan(100);
    expect(offending(panel)).toEqual([]);
  });

  it('is never "turma" in the E2E suite', () => {
    expect(Object.keys(e2e).length).toBeGreaterThan(3);
    expect(offending(e2e)).toEqual([]);
  });
});

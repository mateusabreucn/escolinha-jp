import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// DEV-181: pt-BR messages of the groups and trainings modules say "treino agendado", never
// "atribuição", and "grupo", never "turma". Only string literals count: identifiers and
// comments stay English.

const SERVICES = [
  '../groups/groups.service.ts',
  './assignments.service.ts',
  './feedback.service.ts',
  './trainings.service.ts',
];

/** Every single-quoted, double-quoted or template string literal in the file. */
function literalsOf(path: string): string[] {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  return [...source.matchAll(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g)].map(
    (match) => match[0],
  );
}

describe('pt-BR messages of groups and trainings', () => {
  it.each(SERVICES)('%s never says "atribuição" or "turma"', (path) => {
    const offending = literalsOf(path).filter((text) => /atribu[ií]|turma/i.test(text));
    expect(offending).toEqual([]);
  });
});

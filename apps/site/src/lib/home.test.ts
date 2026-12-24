import type { MarkdownDocument } from '@escolinha/shared';
import { describe, expect, it } from 'vitest';
import { findNextRace, heroRaceSize, splitStory } from './home';

const NOW = new Date('2027-05-01T15:00:00Z');
const race = (raceDate: string, registrationUrl: string | null = null) => ({
  raceDate,
  registrationUrl,
});

const paragraphs = (...texts: string[]): MarkdownDocument => ({
  type: 'document',
  children: texts.map((text) => ({ type: 'paragraph', children: [{ type: 'text', text }] })),
});

describe('findNextRace', () => {
  it('returns the earliest race that has not passed, whatever the order of the list', () => {
    const next = race('2027-06-13');
    expect(findNextRace([race('2027-08-22'), race('2027-04-04'), next], NOW)).toBe(next);
  });

  it('keeps the next race even when only a later one has a registration link', () => {
    const next = race('2027-06-13');
    expect(findNextRace([next, race('2027-08-22', 'https://example.org/')], NOW)).toBe(next);
  });

  it('still counts a race on its own day in Rio Verde', () => {
    const today = race('2027-05-01');
    expect(findNextRace([today], new Date('2027-05-02T01:30:00Z'))).toBe(today);
  });

  it('returns null when every race has passed or there is none', () => {
    expect(findNextRace([race('2027-04-04')], NOW)).toBeNull();
    expect(findNextRace([], NOW)).toBeNull();
  });
});

describe('heroRaceSize', () => {
  it.each([
    ['1ª Etapa', 'xl'],
    ['Corrida de Aniversário', 'lg'],
    ['Corrida Especial de Aniversário da Cidade', 'md'],
    ['Corrida Especial de Aniversário da Cidade de Rio Verde e do Sudoeste Goiano', 'sm'],
  ] as const)('%s uses the %s size', (title, size) => {
    expect(heroRaceSize(title)).toBe(size);
  });
});

describe('splitStory', () => {
  const long = 'Texto da história da fundação. '.repeat(12).trim();

  it('shows the first paragraph and keeps the rest for the full story', () => {
    const { lead, rest } = splitStory(paragraphs(long, 'Segundo. '.repeat(30), 'Terceiro.'));
    expect(lead?.children).toHaveLength(1);
    expect(rest?.children).toHaveLength(2);
  });

  it('keeps a short text whole, even in several paragraphs', () => {
    const story = paragraphs('Projeto social de atletismo.', 'Venha treinar com a gente.');
    expect(splitStory(story)).toEqual({ lead: story, rest: null });
  });

  it('does not stop at a short opening line', () => {
    const { lead, rest } = splitStory(paragraphs('Boas-vindas!', long, long));
    expect(lead?.children).toHaveLength(2);
    expect(rest?.children).toHaveLength(1);
  });

  it('does not hide a leftover too short to deserve a button', () => {
    const story = paragraphs(long, 'Venha treinar.');
    expect(splitStory(story)).toEqual({ lead: story, rest: null });
  });

  it('accepts an empty text', () => {
    expect(splitStory(null)).toEqual({ lead: null, rest: null });
  });
});

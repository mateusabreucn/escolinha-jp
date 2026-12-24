import {
  siteRaceStatus,
  type MarkdownBlock,
  type MarkdownDocument,
  type MarkdownInline,
} from '@escolinha/shared';

/** The race that leads the hero: the earliest one whose day has not passed in Rio Verde. */
export function findNextRace<T extends { raceDate: string; registrationUrl: string | null }>(
  races: readonly T[],
  now: Date,
): T | null {
  return races.reduce<T | null>((next, race) => {
    if (siteRaceStatus(race, now) === 'closed') return next;
    return next === null || race.raceDate < next.raceDate ? race : next;
  }, null);
}

export type HeroRaceSize = 'xl' | 'lg' | 'md' | 'sm';

/**
 * Type size of the race title in the hero. A title may have 120 characters, and the date and
 * "Inscreva-se" under it must stay on the first screen of a phone, so long titles get smaller type.
 */
export function heroRaceSize(title: string): HeroRaceSize {
  if (title.length <= 12) return 'xl';
  if (title.length <= 24) return 'lg';
  if (title.length <= 48) return 'md';
  return 'sm';
}

/** The opening shown at once has at least this many characters (a greeting alone is not enough). */
const LEAD_MIN = 160;
/** A leftover shorter than this is shown with the opening instead of behind a button. */
const REST_MIN = 120;

function inlineLength(nodes: readonly MarkdownInline[]): number {
  return nodes.reduce((total, node) => {
    if (node.type === 'text') return total + node.text.length;
    if (node.type === 'lineBreak') return total;
    return total + inlineLength(node.children);
  }, 0);
}

function blockLength(block: MarkdownBlock): number {
  return block.type === 'paragraph'
    ? inlineLength(block.children)
    : block.items.reduce((total, item) => total + inlineLength(item), 0);
}

/**
 * Splits "Quem somos" into the opening and the rest, behind "Ler a história completa". A block is
 * never cut in the middle; a short text comes back whole, with no rest.
 */
export function splitStory(story: MarkdownDocument | null): {
  lead: MarkdownDocument | null;
  rest: MarkdownDocument | null;
} {
  if (story === null) return { lead: null, rest: null };

  let length = 0;
  let end = 0;
  while (end < story.children.length && length < LEAD_MIN) {
    length += blockLength(story.children[end]!);
    end += 1;
  }
  const rest = story.children.slice(end);
  if (rest.reduce((total, block) => total + blockLength(block), 0) < REST_MIN) {
    return { lead: story, rest: null };
  }
  return {
    lead: { ...story, children: story.children.slice(0, end) },
    rest: { ...story, children: rest },
  };
}

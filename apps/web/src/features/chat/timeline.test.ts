import type { ChatItem } from '@escolinha/api-client';
import { describe, expect, it } from 'vitest';
import { answered, assigned, commented, message } from './test-fixtures';
import { arrivals, itemKey, mergeItems, refreshed, type TimelineData } from './timeline';

const at = (minute: number) => `2026-12-02T15:${String(minute).padStart(2, '0')}:00.000Z`;
const keys = (items: ChatItem[]) => items.map(itemKey);

function data(items: ChatItem[], overrides: Partial<TimelineData> = {}): TimelineData {
  return {
    athlete: { id: 'a', fullName: 'Maria Souza' },
    canPost: true,
    items,
    olderCursor: null,
    newerCursor: 'n',
    ...overrides,
  };
}

describe('mergeItems', () => {
  it('replaces an item that comes again instead of adding it twice', () => {
    const first = message({ at: at(1), body: 'antes' });
    const again = { ...first, body: null, deletedAt: at(2) };
    const merged = mergeItems([first], [again]);
    expect(merged).toEqual([again]);
  });

  it('tells apart items of different types with the same id', () => {
    const training = assigned();
    const same = message({ id: training.id });
    expect(mergeItems([training], [same])).toHaveLength(2);
  });

  it('puts a late item in its place by time, not at the end', () => {
    const [one, two, three] = [1, 2, 3].map((minute) => message({ at: at(minute) }));
    expect(keys(mergeItems([one!, three!], [two!]))).toEqual(keys([one!, two!, three!]));
  });
});

describe('refreshed', () => {
  const [one, two, three, four] = [1, 2, 3, 4].map((minute) => message({ at: at(minute) })) as [
    ChatItem,
    ChatItem,
    ChatItem,
    ChatItem,
  ];

  it('drops what the API no longer returns inside the range it covers', () => {
    const next = refreshed(data([one, two, three]), data([one, three]));
    expect(keys(next.items)).toEqual(keys([one, three]));
  });

  it('keeps the older page loaded while the refresh was on its way', () => {
    const current = data([one, two, three], { olderCursor: 'before-one' });
    const next = refreshed(current, data([three, four], { olderCursor: 'before-three' }));
    expect(keys(next.items)).toEqual(keys([one, two, three, four]));
    expect(next.olderCursor).toBe('before-one');
  });
});

describe('arrivals', () => {
  it('counts what is newer than the start of the page, never an older page', () => {
    const [one, two, three] = [1, 2, 3].map((minute) => message({ at: at(minute) }));
    expect(keys(arrivals([two!], [one!, two!, three!]))).toEqual(keys([three!]));
    expect(arrivals([], [one!])).toEqual([]);
  });

  it('counts every type of item', () => {
    const first = assigned();
    const rest = [answered(), commented()];
    expect(arrivals([first], [first, ...rest])).toEqual(rest);
  });
});

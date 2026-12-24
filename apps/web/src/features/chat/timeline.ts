import type { ChatItem, ChatTimeline } from '@escolinha/api-client';

/** What the open conversation holds: every page loaded so far, as one run of items. */
export type TimelineData = Omit<ChatTimeline, 'hasNewer'>;

/** An item is known by its type and its id together: two types may share an id. */
export const itemKey = ({ type, id }: Pick<ChatItem, 'type' | 'id'>): string => `${type}:${id}`;

/** The API's order for items of the same instant (`ITEM_RANK` in the chat module). */
const RANK: Record<ChatItem['type'], number> = {
  training_assigned: 1,
  answer_sent: 2,
  training_comment: 3,
  message: 4,
};

/** Oldest first. Instants come in one format, so they sort as text. */
export function compareItems(a: ChatItem, b: ChatItem): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1;
  if (a.type !== b.type) return RANK[a.type] - RANK[b.type];
  return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
}

/**
 * `incoming` over `current`. A poll repeats the last seconds, so an item that is already there is
 * replaced and never added twice, and one that arrives late goes to its place in time.
 */
export function mergeItems(current: ChatItem[], incoming: ChatItem[]): ChatItem[] {
  if (incoming.length === 0) return current;
  const items = new Map(current.map((item) => [itemKey(item), item]));
  for (const item of incoming) items.set(itemKey(item), item);
  return [...items.values()].sort(compareItems);
}

/**
 * The conversation after a refresh. Inside the range that was read again the API's answer is the
 * truth, so what it no longer returns goes. Older pages loaded meanwhile stay, with their cursor.
 */
export function refreshed(current: TimelineData | undefined, fresh: TimelineData): TimelineData {
  const start = fresh.items[0];
  if (!current || !start || fresh.olderCursor === null) return fresh;
  const older = current.items.filter((item) => compareItems(item, start) < 0);
  if (older.length === 0) return fresh;
  return { ...fresh, items: mergeItems(older, fresh.items), olderCursor: current.olderCursor };
}

/** The items of `next` that arrived since `previous`; an older page loaded above is not news. */
export function arrivals(previous: ChatItem[], next: ChatItem[]): ChatItem[] {
  const start = previous[0];
  if (!start || previous === next) return [];
  const known = new Set(previous.map(itemKey));
  return next.filter((item) => !known.has(itemKey(item)) && compareItems(item, start) > 0);
}

/** Who wrote an item, when the item says so. */
export const authorOf = (item: ChatItem) =>
  item.type === 'message' || item.type === 'training_comment' ? item.author : null;

/** What counts as unread and is worth announcing: a message or comment someone else wrote. */
export function isFromSomeoneElse(item: ChatItem, userId: string): boolean {
  const author = authorOf(item);
  return author !== null && author.userId !== userId;
}

import { z } from 'zod';

// Cursors are opaque to the client: base64url JSON. They hold ids and instants only, never a name
// or a text, because they travel in the URL.

/** `Date` turns February 31 into March 3, where the database refuses it. */
const isRealInstant = (at: string) => {
  const parsed = new Date(at);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 19) === at.slice(0, 19);
};

/** An instant of the database with its microseconds, always in this form, so it sorts as text. */
const preciseInstant = z
  .string()
  .regex(/^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/)
  .refine(isRealInstant);

/**
 * A place in the timeline: instant, then the kind of item, then its id. Two items never share
 * one, so the order is total even when many have the same instant.
 */
const positionSchema = z.object({
  at: preciseInstant,
  rank: z.int().min(0).max(9),
  id: z.uuid(),
});
export type Position = z.infer<typeof positionSchema>;

/** The place of a conversation in the list: its last item's instant (null: none) and athlete. */
const conversationCursorSchema = z.object({
  at: preciseInstant.nullable(),
  athleteId: z.uuid(),
});
export type ConversationCursor = z.infer<typeof conversationCursorSchema>;

const encode = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

function decode(raw: string): unknown {
  try {
    return JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
}

export const encodePosition = ({ at, rank, id }: Position): string => encode({ at, rank, id });
export const encodeConversationCursor = ({ at, athleteId }: ConversationCursor): string =>
  encode({ at, athleteId });

/** A query parameter holding a cursor; anything the API did not write is a 400. */
const cursorParam = <T>(schema: z.ZodType<T>) =>
  z
    .string()
    .max(500)
    .refine((raw) => schema.safeParse(decode(raw)).success, 'invalid cursor');
export const positionParam = cursorParam(positionSchema);
export const conversationCursorParam = cursorParam(conversationCursorSchema);

/** After the parameter was validated by the schemas above. */
export const decodePosition = (raw: string): Position => positionSchema.parse(decode(raw));
export const decodeConversationCursor = (raw: string): ConversationCursor =>
  conversationCursorSchema.parse(decode(raw));

/** The earlier of two places in the timeline. */
export function earlier(a: Position, b: Position): Position {
  if (a.at !== b.at) return a.at < b.at ? a : b;
  if (a.rank !== b.rank) return a.rank < b.rank ? a : b;
  return a.id < b.id ? a : b;
}

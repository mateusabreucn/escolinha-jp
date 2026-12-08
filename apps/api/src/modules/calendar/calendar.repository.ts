import { and, asc, eq, gt, isNull, lt } from 'drizzle-orm';
import { calendarFeedTokens, events, users } from '../../db/schema/index.js';
import type { DbExecutor } from '../auth/auth.repository.js';
import type { IcsEvent } from './calendar.ics.js';

export async function findFeedCreatedAt(db: DbExecutor, userId: string): Promise<Date | null> {
  const [row] = await db
    .select({ createdAt: calendarFeedTokens.createdAt })
    .from(calendarFeedTokens)
    .where(eq(calendarFeedTokens.userId, userId));
  return row?.createdAt ?? null;
}

/** One row per user: writing a new hash is what stops the old link. */
export async function saveFeedToken(
  db: DbExecutor,
  userId: string,
  tokenHash: string,
  createdAt: Date,
): Promise<void> {
  await db
    .insert(calendarFeedTokens)
    .values({ userId, tokenHash, createdAt })
    .onConflictDoUpdate({ target: calendarFeedTokens.userId, set: { tokenHash, createdAt } });
}

/** Whether there was a link to delete. */
export async function deleteFeedToken(db: DbExecutor, userId: string): Promise<boolean> {
  const rows = await db
    .delete(calendarFeedTokens)
    .where(eq(calendarFeedTokens.userId, userId))
    .returning({ userId: calendarFeedTokens.userId });
  return rows.length > 0;
}

/** Whether the hash is the link of a user who may still use it: active and not deleted. */
export async function isUsableFeedToken(db: DbExecutor, tokenHash: string): Promise<boolean> {
  const rows = await db
    .select({ userId: users.id })
    .from(calendarFeedTokens)
    .innerJoin(users, eq(users.id, calendarFeedTokens.userId))
    .where(
      and(
        eq(calendarFeedTokens.tokenHash, tokenHash),
        eq(users.status, 'active'),
        isNull(users.deletedAt),
      ),
    );
  return rows.length > 0;
}

/** Open events that overlap `[from, to)`, with only the columns a feed entry may show. */
export async function listOpenEventsBetween(
  db: DbExecutor,
  from: Date,
  to: Date,
): Promise<IcsEvent[]> {
  return db
    .select({
      id: events.id,
      title: events.title,
      startsAt: events.startsAt,
      endsAt: events.endsAt,
      locationText: events.locationText,
      city: events.city,
      state: events.state,
      cancelledAt: events.cancelledAt,
      updatedAt: events.updatedAt,
    })
    .from(events)
    .where(and(eq(events.access, 'open'), gt(events.endsAt, from), lt(events.startsAt, to)))
    .orderBy(asc(events.startsAt), asc(events.id));
}

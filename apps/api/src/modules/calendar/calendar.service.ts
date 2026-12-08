import { createHash, randomBytes } from 'node:crypto';
import { can, type Actor } from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { forbidden, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import { buildCalendar } from './calendar.ics.js';
import {
  deleteFeedToken,
  findFeedCreatedAt,
  isUsableFeedToken,
  listOpenEventsBetween,
  saveFeedToken,
} from './calendar.repository.js';

export interface CalendarDeps {
  db: Db;
  /** The panel origin, which also serves the API under `/api`. */
  appUrl: string;
  now: () => Date;
}

// M7-D13: from 30 days ago to 365 days ahead.
const DAY_MS = 24 * 60 * 60_000;
const DAYS_BACK = 30;
const DAYS_AHEAD = 365;

const ENTITY = 'calendar_feed';

/** SHA-256 hex digest: the only form of the token the database holds (M7-D13). */
const hashFeedToken = (token: string) => createHash('sha256').update(token).digest('hex');

function assertManagesFeed(actor: Actor): void {
  if (!can(actor, 'calendarFeed.manage')) throw forbidden();
}

export async function getOwnFeed({ db }: CalendarDeps, actor: Actor) {
  assertManagesFeed(actor);
  const createdAt = await findFeedCreatedAt(db, actor.userId);
  return { active: createdAt !== null, createdAt: createdAt?.toISOString() ?? null };
}

/**
 * Creates the caller's link, or replaces it. The URL is returned here and never again: only the
 * token's hash is kept. Audited `calendar_feed.create`, without the token or its hash.
 */
export async function createOwnFeed(
  { db, appUrl, now }: CalendarDeps,
  actor: Actor,
  ip: string,
): Promise<{ url: string }> {
  assertManagesFeed(actor);
  const token = randomBytes(32).toString('base64url');
  await db.transaction(async (tx) => {
    await saveFeedToken(tx, actor.userId, hashFeedToken(token), now());
    await recordAudit(tx, {
      actor,
      action: 'calendar_feed.create',
      entity: ENTITY,
      entityId: actor.userId,
      ip,
    });
  });
  return { url: `${appUrl}/api/calendar/feed.ics?token=${token}` };
}

/** Disables the caller's link. Audited `calendar_feed.revoke` only when there was one. */
export async function revokeOwnFeed({ db }: CalendarDeps, actor: Actor, ip: string): Promise<void> {
  assertManagesFeed(actor);
  await db.transaction(async (tx) => {
    if (!(await deleteFeedToken(tx, actor.userId))) return;
    await recordAudit(tx, {
      actor,
      action: 'calendar_feed.revoke',
      entity: ENTITY,
      entityId: actor.userId,
      ip,
    });
  });
}

/**
 * The public feed. The token is the only credential: an unknown one, or one of a user who is not
 * active or is deleted, answers the same 404. Every valid token gets the same open events.
 */
export async function readFeed({ db, appUrl, now }: CalendarDeps, token: string): Promise<string> {
  if (!(await isUsableFeedToken(db, hashFeedToken(token)))) throw notFound();
  const at = now();
  const events = await listOpenEventsBetween(
    db,
    new Date(at.getTime() - DAYS_BACK * DAY_MS),
    new Date(at.getTime() + DAYS_AHEAD * DAY_MS),
  );
  return buildCalendar(events, { appUrl, now: at });
}

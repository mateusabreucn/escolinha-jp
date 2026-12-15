import type { AttendanceRecord, CurrentUserWithContexts } from '@escolinha/api-client';
import type { AttendanceStatus } from '@escolinha/shared';
import { isOfTarget, targetOf, type RollCallTarget, type SourceFields } from './source';

/**
 * The browser database of the offline roll call (M6-D6), on the raw IndexedDB API (three small
 * stores do not need a library). Everything is keyed by the user id, so another user on the same
 * phone never sees nor sends someone else's marks.
 *
 * - `rollCalls`: the opened roll calls (header, frozen list, clock offset), per user and session.
 * - `marks`: the queue, one entry per tap, in tap order (auto-increment id).
 * - `session`: the last `GET /auth/me` answer of a user who opened a roll call, used only when the
 *   network is down: by the roll call routes, and by the session error screen of the other routes to
 *   offer that user's stored roll calls.
 *
 * A roll call is of a scheduled training or of an event day (`source.ts`). Event ones fit the same
 * stores with no new version (M7-D34), so a phone with marks queued by M6 sends them as before.
 */
const DB_NAME = 'escolinha-attendance';
const DB_VERSION = 1;

export type AttendanceMark = AttendanceStatus | null;

export interface RollCallHeader {
  title: string;
  targetName: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  locationName: string | null;
}

export interface StoredRecord extends AttendanceRecord {
  /** The server kept a newer mark than this phone's (a `stale` answer): say so on the row. */
  overridden?: boolean;
  /** The roll call's `revision` when a sync answer or an add last wrote this record. */
  revision?: number;
}

export interface StoredRollCall extends SourceFields {
  userId: string;
  sessionId: string;
  header: RollCallHeader;
  openedAt: string;
  /** What the server last said, updated by every answer; queued taps are shown over it. */
  records: StoredRecord[];
  /** Server clock minus device clock, from the `Date` header of the last real answer. */
  clockOffsetMs: number;
  /** The latest `markedAt` queued, so taps keep their order when the offset moves a little. */
  lastMarkedAt: string | null;
  /**
   * Bumped by every write that comes from a server answer other than the opening (a sync batch,
   * an add, a removal), so an opening answer older than them never rolls them back.
   */
  revision?: number;
  /** Athletes removed from this phone, with the revision of the removal. */
  removedAthletes?: Record<string, number>;
}

export interface QueuedMark extends SourceFields {
  id: number;
  userId: string;
  sessionId: string;
  athleteId: string;
  fullName: string;
  status: AttendanceMark;
  /** Device time corrected to the server's clock (M6-D7). */
  markedAt: string;
  /** `failed`: refused by the server, listed in "Não enviadas" until discarded. */
  state: 'pending' | 'failed';
  /** pt-BR reason of a failed mark. */
  reason: string | null;
}

export type NewQueuedMark = Omit<QueuedMark, 'id'>;

/**
 * The cached `/auth/me` answer: only what the roll call and the shell's permissions need. No
 * e-mail and no names of the athletes the user acts for stay on the phone.
 */
export type CachedUser = Pick<
  CurrentUserWithContexts,
  'id' | 'personId' | 'fullName' | 'roles' | 'derived' | 'derivedRoles' | 'coachId'
>;

export const ROLL_CALLS = 'rollCalls';
export const MARKS = 'marks';
const SESSION = 'session';
const CURRENT_USER_KEY = 'current';

let connection: { factory: IDBFactory; db: Promise<IDBDatabase> } | null = null;

function open(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      const rollCalls = db.createObjectStore(ROLL_CALLS, { keyPath: ['userId', 'sessionId'] });
      rollCalls.createIndex('byAssignment', ['userId', 'assignmentId']);
      const marks = db.createObjectStore(MARKS, { keyPath: 'id', autoIncrement: true });
      marks.createIndex('byUser', 'userId');
      db.createObjectStore(SESSION);
    };
    request.onsuccess = () => {
      const db = request.result;
      // Another tab upgrading the database: let it, this tab reopens on its next call.
      db.onversionchange = () => {
        db.close();
        connection = null;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
    request.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

function database(): Promise<IDBDatabase> {
  // Tests swap the factory between cases; a new one means a new, empty database.
  const factory = globalThis.indexedDB;
  if (connection?.factory !== factory) {
    connection = { factory, db: open(factory) };
    connection.db.catch(() => {
      connection = null;
    });
  }
  return connection.db;
}

export function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

/**
 * Runs `work` in one transaction and resolves once it is committed, so a caller that awaits it
 * knows the data is on disk (a tap changes the row only after this).
 */
export async function transaction<T>(
  stores: string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  const db = await database();
  const tx = db.transaction(stores, mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
  let result: T;
  try {
    result = await work(tx);
  } catch (error) {
    tx.abort();
    await done.catch(() => undefined);
    throw error;
  }
  await done;
  return result;
}

export async function getAllMarks(tx: IDBTransaction, userId: string): Promise<QueuedMark[]> {
  const index = tx.objectStore(MARKS).index('byUser');
  const marks = await requestResult(index.getAll(IDBKeyRange.only(userId)));
  return (marks as QueuedMark[]).sort((a, b) => a.id - b.id);
}

export async function getRollCallIn(
  tx: IDBTransaction,
  userId: string,
  sessionId: string,
): Promise<StoredRollCall | undefined> {
  return (await requestResult(tx.objectStore(ROLL_CALLS).get([userId, sessionId]))) as
    StoredRollCall | undefined;
}

export function readMarks(userId: string): Promise<QueuedMark[]> {
  return transaction([MARKS], 'readonly', (tx) => getAllMarks(tx, userId));
}

/**
 * A training roll call is found by its index. An event one has no `assignmentId`, so it is not
 * indexed: the user's roll calls are read by primary key range (arrays sort after every string).
 */
async function findRollCall(
  tx: IDBTransaction,
  userId: string,
  target: RollCallTarget,
): Promise<StoredRollCall | undefined> {
  const store = tx.objectStore(ROLL_CALLS);
  if (target.kind === 'training') {
    const index = store.index('byAssignment');
    return (await requestResult(index.get([userId, target.assignmentId]))) as
      StoredRollCall | undefined;
  }
  const mine = (await requestResult(
    store.getAll(IDBKeyRange.bound([userId], [userId, []])),
  )) as StoredRollCall[];
  return mine.find((rollCall) => isOfTarget(rollCall, target));
}

export function readRollCall(
  userId: string,
  target: RollCallTarget,
): Promise<StoredRollCall | undefined> {
  return transaction([ROLL_CALLS], 'readonly', (tx) => findRollCall(tx, userId, target));
}

export function readCachedUser(): Promise<CachedUser | undefined> {
  return transaction([SESSION], 'readonly', async (tx) => {
    return (await requestResult(tx.objectStore(SESSION).get(CURRENT_USER_KEY))) as
      CachedUser | undefined;
  });
}

/** A stored entry this screen can list: the database may hold what an older version wrote. */
function isListable(rollCall: StoredRollCall): boolean {
  const { header, records } = rollCall;
  return (
    targetOf(rollCall) !== null &&
    Array.isArray(records) &&
    typeof header?.title === 'string' &&
    typeof header.targetName === 'string' &&
    typeof header.date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(header.date) &&
    !Number.isNaN(Date.parse(header.date))
  );
}

const newestFirst = (a: StoredRollCall, b: StoredRollCall) =>
  `${b.header.date} ${b.header.startTime ?? ''}`.localeCompare(
    `${a.header.date} ${a.header.startTime ?? ''}`,
  );

/**
 * What the session error screen may offer without a confirmed session (M6-D6): the roll calls of
 * the remembered user dated `today` or with marks still to send, newest first. One transaction, so
 * a sign out in between offers nothing of the user who left.
 */
export function readOfferedRollCalls(today: string): Promise<StoredRollCall[]> {
  return transaction([SESSION, ROLL_CALLS, MARKS], 'readonly', async (tx) => {
    const cached = (await requestResult(tx.objectStore(SESSION).get(CURRENT_USER_KEY))) as
      CachedUser | undefined;
    if (!cached) return [];
    const waiting = new Set(
      (await getAllMarks(tx, cached.id))
        .filter((mark) => mark.state === 'pending')
        .map((mark) => mark.sessionId),
    );
    const all = (await requestResult(tx.objectStore(ROLL_CALLS).getAll())) as StoredRollCall[];
    return all
      .filter((rollCall) => rollCall.userId === cached.id && isListable(rollCall))
      .filter((rollCall) => rollCall.header.date === today || waiting.has(rollCall.sessionId))
      .sort(newestFirst);
  });
}

export function writeCachedUser(user: CurrentUserWithContexts): Promise<void> {
  const { id, personId, fullName, roles, derived, derivedRoles, coachId } = user;
  const cached: CachedUser = { id, personId, fullName, roles, derived, derivedRoles, coachId };
  return transaction([SESSION], 'readwrite', async (tx) => {
    await requestResult(tx.objectStore(SESSION).put(cached, CURRENT_USER_KEY));
  });
}

/**
 * Signing out on a shared phone: the cached user goes, and so do the roll calls of that user with
 * nothing left to send. Queued and refused marks stay (with their roll call, to show them) until
 * the same user signs in again (M6-D6).
 */
export function forgetSignedOutUser(userId: string): Promise<void> {
  return transaction([SESSION, ROLL_CALLS, MARKS], 'readwrite', async (tx) => {
    const session = tx.objectStore(SESSION);
    const cached = (await requestResult(session.get(CURRENT_USER_KEY))) as CachedUser | undefined;
    if (cached?.id === userId) await requestResult(session.delete(CURRENT_USER_KEY));

    const keep = new Set((await getAllMarks(tx, userId)).map((mark) => mark.sessionId));
    const rollCalls = tx.objectStore(ROLL_CALLS);
    const mine = (await requestResult(rollCalls.getAll())) as StoredRollCall[];
    for (const rollCall of mine) {
      if (rollCall.userId === userId && !keep.has(rollCall.sessionId)) {
        await requestResult(rollCalls.delete([rollCall.userId, rollCall.sessionId]));
      }
    }
  });
}

/**
 * The roll calls dated before `today` (`YYYY-MM-DD`) that have no mark left to send, queued or
 * refused, of their own user (M6-D6: those stay until sent or discarded). A past roll call has no
 * use once nothing is left to send, and it holds the names of minors. `keep` names the ones in use
 * on screen. Returns how many were deleted. An entry whose date cannot be read stays.
 */
export function forgetRollCallsBefore(
  today: string,
  keep: (userId: string, sessionId: string) => boolean,
): Promise<number> {
  return transaction([ROLL_CALLS, MARKS], 'readwrite', async (tx) => {
    const marks = (await requestResult(tx.objectStore(MARKS).getAll())) as QueuedMark[];
    const withMarks = new Set(marks.map((mark) => `${mark.userId}:${mark.sessionId}`));
    const store = tx.objectStore(ROLL_CALLS);
    const all = (await requestResult(store.getAll())) as StoredRollCall[];
    let deleted = 0;
    for (const rollCall of all) {
      const date: unknown = rollCall.header?.date;
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date >= today) continue;
      if (withMarks.has(`${rollCall.userId}:${rollCall.sessionId}`)) continue;
      if (keep(rollCall.userId, rollCall.sessionId)) continue;
      await requestResult(store.delete([rollCall.userId, rollCall.sessionId]));
      deleted += 1;
    }
    return deleted;
  });
}

/** Forgets the stored copy of a roll call the API no longer opens for this user. */
export function forgetRollCall(userId: string, target: RollCallTarget): Promise<void> {
  return transaction([ROLL_CALLS], 'readwrite', async (tx) => {
    const found = await findRollCall(tx, userId, target);
    if (found) {
      await requestResult(tx.objectStore(ROLL_CALLS).delete([found.userId, found.sessionId]));
    }
  });
}

/**
 * The cached user is the last `/auth/me` answer (M6-D6): once the API confirms someone else
 * (`keepUserId`) or answers 401 (`null`), the previous one opens nothing any more. Their queued
 * and refused marks stay for them, as on sign out.
 */
export async function forgetCachedUserUnless(keepUserId: string | null): Promise<void> {
  const cached = await readCachedUser();
  if (cached && cached.id !== keepUserId) await forgetSignedOutUser(cached.id);
}

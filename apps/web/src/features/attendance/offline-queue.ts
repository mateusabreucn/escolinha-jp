import type {
  AttendanceMarksResult,
  AttendanceRecord,
  AttendanceSession,
  EventAttendanceSession,
} from '@escolinha/api-client';
import {
  MARKS,
  ROLL_CALLS,
  getAllMarks,
  getRollCallIn,
  requestResult,
  transaction,
  type AttendanceMark,
  type QueuedMark,
  type RollCallHeader,
  type StoredRecord,
  type StoredRollCall,
} from './offline-db';
import { sourceFields, targetOf, type RollCallTarget } from './source';

// Change notifications: the screens re-read the database when the queue or a roll call changes,
// in this tab and in the others (a second tab shows the same counts).

const DB_CHANNEL = 'escolinha-attendance';

type Listener = () => void;
const listeners = new Set<Listener>();
let channel: BroadcastChannel | null | undefined;

function broadcast(): BroadcastChannel | null {
  if (channel === undefined) {
    channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(DB_CHANNEL);
    if (channel) channel.onmessage = () => notifyHere();
  }
  return channel;
}

function notifyHere() {
  for (const listener of [...listeners]) listener();
}

export function notifyQueueChanged() {
  notifyHere();
  broadcast()?.postMessage('changed');
}

export function onQueueChange(listener: Listener): () => void {
  broadcast();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A tap is trusted when it is at most this far ahead of the last one (clock offset jitter). */
const ORDER_WINDOW_MS = 5_000;

/**
 * The tap time on the server's clock (M6-D7): device time plus the measured offset. Taps of one
 * roll call never go back in time when a new measurement moves the offset by a second.
 */
function correctedTimes(rollCall: StoredRollCall, count: number): string[] {
  const now = Date.now() + rollCall.clockOffsetMs;
  const last = rollCall.lastMarkedAt === null ? null : Date.parse(rollCall.lastMarkedAt);
  const start = last !== null && last >= now && last - now < ORDER_WINDOW_MS ? last + 1 : now;
  return Array.from({ length: count }, (_, index) => new Date(start + index).toISOString());
}

export interface Tap {
  athleteId: string;
  fullName: string;
  status: AttendanceMark;
}

/**
 * Writes taps to the queue, in one transaction with the roll call they belong to. Resolves once
 * committed: only then does the screen change (M6-D6).
 */
export async function queueTaps(userId: string, sessionId: string, taps: Tap[]): Promise<void> {
  if (taps.length === 0) return;
  await transaction([ROLL_CALLS, MARKS], 'readwrite', async (tx) => {
    const rollCall = await getRollCallIn(tx, userId, sessionId);
    const target = rollCall && targetOf(rollCall);
    // A mark that could not say where it belongs is never queued.
    if (!rollCall || !target) throw new Error('roll call not stored');
    const times = correctedTimes(rollCall, taps.length);
    const marks = tx.objectStore(MARKS);
    for (const [index, tap] of taps.entries()) {
      await requestResult(
        marks.add({
          userId,
          sessionId,
          ...sourceFields(target),
          ...tap,
          markedAt: times[index],
          state: 'pending',
          reason: null,
        }),
      );
    }
    const tapped = new Set(taps.map((tap) => tap.athleteId));
    await requestResult(
      tx.objectStore(ROLL_CALLS).put({
        ...rollCall,
        lastMarkedAt: times[times.length - 1] ?? rollCall.lastMarkedAt,
        records: rollCall.records.map((record) =>
          tapped.has(record.athleteId) ? { ...record, overridden: false } : record,
        ),
      } satisfies StoredRollCall),
    );
  });
  notifyQueueChanged();
}

function targetOfSession(session: AttendanceSession | EventAttendanceSession): RollCallTarget {
  return 'eventId' in session
    ? { kind: 'event', eventId: session.eventId, date: session.date }
    : { kind: 'training', assignmentId: session.assignmentId };
}

/** The list in the order of a roll call. */
export const byName = (a: StoredRecord, b: StoredRecord) =>
  a.fullName.localeCompare(b.fullName, 'pt-BR');

/**
 * Stores what opening a roll call answered. The list is the server's, except where
 * this phone learned something newer after the request left (`baseRevision`): a sync answer, an
 * athlete added or removed. Those win, so an older opening answer never rolls them back. The clock
 * offset is replaced only by a real measurement and the order guard is kept.
 */
export async function storeOpenedRollCall(
  userId: string,
  session: AttendanceSession | EventAttendanceSession,
  header: RollCallHeader,
  clockOffsetMs: number | null,
  baseRevision = 0,
): Promise<void> {
  await transaction([ROLL_CALLS], 'readwrite', async (tx) => {
    const previous = await getRollCallIn(tx, userId, session.id);
    const newer = (revision: number | undefined) => (revision ?? 0) > baseRevision;
    const removedAthletes = previous?.removedAthletes ?? {};
    const removedSince = new Set(
      Object.entries(removedAthletes)
        .filter(([, revision]) => newer(revision))
        .map(([athleteId]) => athleteId),
    );
    const known = new Map(previous?.records.map((record) => [record.athleteId, record]));
    const fromServer = new Set(session.records.map((record) => record.athleteId));

    const records: StoredRecord[] = session.records
      .filter((record) => !removedSince.has(record.athleteId))
      .map((record) => {
        const local = known.get(record.athleteId);
        if (!local || !newer(local.revision)) return record;
        const { status, markedAt, overridden, revision } = local;
        return { ...record, status, markedAt, overridden, revision };
      });
    for (const local of known.values()) {
      if (!fromServer.has(local.athleteId) && newer(local.revision)) records.push(local);
    }
    records.sort(byName);

    const rollCall: StoredRollCall = {
      userId,
      sessionId: session.id,
      ...sourceFields(targetOfSession(session)),
      header,
      openedAt: session.openedAt,
      records,
      clockOffsetMs: clockOffsetMs ?? previous?.clockOffsetMs ?? 0,
      lastMarkedAt: previous?.lastMarkedAt ?? null,
      revision: previous?.revision ?? 0,
      removedAthletes,
    };
    await requestResult(tx.objectStore(ROLL_CALLS).put(rollCall));
  });
  notifyQueueChanged();
}

export async function storeClockOffset(userId: string, sessionId: string, offsetMs: number) {
  await transaction([ROLL_CALLS], 'readwrite', async (tx) => {
    const rollCall = await getRollCallIn(tx, userId, sessionId);
    if (rollCall) {
      await requestResult(tx.objectStore(ROLL_CALLS).put({ ...rollCall, clockOffsetMs: offsetMs }));
    }
  });
}

/** "Descartar" on a refused mark. */
export async function discardMark(id: number): Promise<void> {
  await transaction([MARKS], 'readwrite', async (tx) => {
    await requestResult(tx.objectStore(MARKS).delete(id));
  });
  notifyQueueChanged();
}

/** An athlete added online (M6-D9): the record the server answered joins the stored list. */
export async function storeAddedRecord(
  userId: string,
  sessionId: string,
  added: AttendanceRecord,
): Promise<void> {
  await transaction([ROLL_CALLS], 'readwrite', async (tx) => {
    const rollCall = await getRollCallIn(tx, userId, sessionId);
    if (!rollCall) return;
    const revision = (rollCall.revision ?? 0) + 1;
    const records = [
      ...rollCall.records.filter((record) => record.athleteId !== added.athleteId),
      { ...added, revision },
    ].sort(byName);
    const removedAthletes = { ...rollCall.removedAthletes };
    delete removedAthletes[added.athleteId];
    await requestResult(
      tx.objectStore(ROLL_CALLS).put({ ...rollCall, records, revision, removedAthletes }),
    );
  });
  notifyQueueChanged();
}

/**
 * An athlete removed online (M6-D9): the row goes, and so do the marks of that athlete still in
 * the queue (the dialog said so; the server would refuse them as `athlete_removed`).
 */
export async function storeRemovedAthlete(
  userId: string,
  sessionId: string,
  athleteId: string,
): Promise<void> {
  await transaction([ROLL_CALLS, MARKS], 'readwrite', async (tx) => {
    const rollCall = await getRollCallIn(tx, userId, sessionId);
    if (rollCall) {
      const revision = (rollCall.revision ?? 0) + 1;
      const records = rollCall.records.filter((record) => record.athleteId !== athleteId);
      const removedAthletes = { ...rollCall.removedAthletes, [athleteId]: revision };
      await requestResult(
        tx.objectStore(ROLL_CALLS).put({ ...rollCall, records, revision, removedAthletes }),
      );
    }
    const marks = tx.objectStore(MARKS);
    for (const mark of await getAllMarks(tx, userId)) {
      if (mark.sessionId === sessionId && mark.athleteId === athleteId) {
        await requestResult(marks.delete(mark.id));
      }
    }
  });
  notifyQueueChanged();
}

/** pt-BR reasons of the marks the server refused one by one (M6-D7). */
const rejectionReasons: Record<AttendanceMarksResult['rejected'][number]['code'], string> = {
  athlete_removed: 'Atleta removido(a) desta chamada.',
  athlete_not_in_session: 'Atleta não faz parte desta chamada.',
};

/**
 * Applies the answer of one batch. Each mark sent is the latest tap of its athlete; the older taps
 * of that athlete still queued were superseded by it and go with it, whatever the answer.
 *
 * - `applied`: the mark leaves the queue and the stored value becomes it.
 * - `stale`: a newer mark won on the server. If this phone has an even later tap of the athlete
 *   queued, that tap decides and the answer is dropped quietly; otherwise the stored value
 *   becomes the server's, and the row says a newer mark prevailed.
 * - `rejected`: the mark stays, as failed, with its reason.
 */
export async function applyBatchResult(
  userId: string,
  sessionId: string,
  sent: QueuedMark[],
  result: AttendanceMarksResult,
): Promise<void> {
  const applied = new Map(result.applied.map((mark) => [mark.athleteId, mark]));
  const stale = new Map(result.stale.map((mark) => [mark.athleteId, mark]));
  const rejected = new Map(result.rejected.map((mark) => [mark.athleteId, mark]));

  await transaction([ROLL_CALLS, MARKS], 'readwrite', async (tx) => {
    const marks = tx.objectStore(MARKS);
    const queue = (await getAllMarks(tx, userId)).filter((mark) => mark.sessionId === sessionId);
    const rollCall = await getRollCallIn(tx, userId, sessionId);
    const records = new Map(rollCall?.records.map((record) => [record.athleteId, record]));
    const revision = (rollCall?.revision ?? 0) + 1;

    for (const mark of sent) {
      const outcome = applied.get(mark.athleteId)
        ? 'applied'
        : stale.get(mark.athleteId)
          ? 'stale'
          : rejected.get(mark.athleteId)
            ? 'rejected'
            : null;
      if (outcome === null) continue; // Not answered: it stays queued and is sent again.

      const sameAthlete = queue.filter(
        (queued) => queued.athleteId === mark.athleteId && queued.state === 'pending',
      );
      for (const older of sameAthlete.filter((queued) => queued.id < mark.id)) {
        await requestResult(marks.delete(older.id));
      }
      const record = records.get(mark.athleteId);

      if (outcome === 'rejected') {
        const code = rejected.get(mark.athleteId)?.code ?? 'athlete_not_in_session';
        await requestResult(
          marks.put({ ...mark, state: 'failed', reason: rejectionReasons[code] }),
        );
        continue;
      }
      await requestResult(marks.delete(mark.id));
      if (!record) continue;
      if (outcome === 'applied') {
        records.set(mark.athleteId, {
          ...record,
          status: mark.status,
          markedAt: mark.markedAt,
          overridden: false,
          revision,
        });
        continue;
      }
      const newer = sameAthlete.some((queued) => queued.id > mark.id);
      const current = stale.get(mark.athleteId)?.current;
      if (!newer && current) {
        records.set(mark.athleteId, {
          ...record,
          status: current.status,
          markedAt: current.markedAt,
          overridden: true,
          revision,
        });
      }
    }
    if (rollCall) {
      await requestResult(
        tx.objectStore(ROLL_CALLS).put({ ...rollCall, records: [...records.values()], revision }),
      );
    }
  });
  notifyQueueChanged();
}

/**
 * The whole batch was refused (closed month, no access, invalid): every mark becomes failed with
 * the reason, never dropped (M6-D7). Older taps of the same athletes were superseded by them.
 */
export async function failBatch(userId: string, sent: QueuedMark[], reason: string) {
  await transaction([MARKS], 'readwrite', async (tx) => {
    const marks = tx.objectStore(MARKS);
    const queue = await getAllMarks(tx, userId);
    for (const mark of sent) {
      for (const older of queue) {
        if (
          older.state === 'pending' &&
          older.sessionId === mark.sessionId &&
          older.athleteId === mark.athleteId &&
          older.id < mark.id
        ) {
          await requestResult(marks.delete(older.id));
        }
      }
      await requestResult(marks.put({ ...mark, state: 'failed', reason }));
    }
  });
  notifyQueueChanged();
}

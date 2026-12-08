import {
  getApiAssignmentsById,
  getApiEventsById,
  getApiEventsByIdAttendanceByDate,
  postApiAssignmentsByIdAttendance,
  postApiEventsByIdAttendanceByDate,
  type AttendanceSession,
  type CurrentUserWithContexts,
  type EventAttendanceSession,
} from '@escolinha/api-client';
import { eventDays, eventPlace } from '@escolinha/shared';
import { readApiError } from '@/features/auth/api-error';
import { targetName } from '@/features/trainings/assignment-labels';
import { withTimeout } from '@/lib/request-timeout';
import { clockOffsetFrom } from './clock';
import { eventDayLabel } from './labels';
import {
  forgetRollCall,
  readRollCall,
  writeCachedUser,
  type RollCallHeader,
  type StoredRollCall,
} from './offline-db';
import { byName, storeOpenedRollCall } from './offline-queue';
import type { EventSource, RollCallTarget } from './source';

// Both throw the API's error body, or the `TypeError` (`TimeoutError`) of a request that got no
// answer (in time).

async function trainingHeader(assignmentId: string): Promise<RollCallHeader> {
  const { data } = await withTimeout((signal) =>
    getApiAssignmentsById({ path: { id: assignmentId }, throwOnError: true, signal }),
  );
  return {
    title: data.training.title,
    targetName: targetName(data.target),
    date: data.date,
    startTime: data.startTime,
    endTime: data.endTime,
    locationName: data.location?.name ?? null,
  };
}

/** Title, "Dia 2 de 3" and place (M7 spec §4.2). */
async function eventHeader({ eventId, date }: EventSource): Promise<RollCallHeader> {
  const { data } = await withTimeout((signal) =>
    getApiEventsById({ path: { id: eventId }, throwOnError: true, signal }),
  );
  const days = eventDays(data);
  return {
    title: data.title,
    targetName: eventDayLabel(days.indexOf(date) + 1, days.length),
    date,
    startTime: null,
    endTime: null,
    locationName: eventPlace(data) || null,
  };
}

function postOpening(
  target: RollCallTarget,
): Promise<{ data: AttendanceSession | EventAttendanceSession; response: Response }> {
  return withTimeout<{ data: AttendanceSession | EventAttendanceSession; response: Response }>(
    (signal) =>
      target.kind === 'training'
        ? postApiAssignmentsByIdAttendance({
            path: { id: target.assignmentId },
            throwOnError: true,
            signal,
          })
        : postApiEventsByIdAttendanceByDate({
            path: { id: target.eventId, date: target.date },
            throwOnError: true,
            signal,
          }),
  );
}

/** Refusals saying this user no longer manages the roll call, or that it is gone. */
export function isGone(target: RollCallTarget, code: string | undefined): boolean {
  if (target.kind === 'training') return code === 'assignment_not_found';
  return code === 'event_not_found' || code === 'forbidden';
}

/** The event takes no roll calls now: what was marked is still read (M7-D35). */
export function isEventRefusal(code: string | undefined): boolean {
  return code === 'event_cancelled' || code === 'event_attendance_disabled';
}

/**
 * Opens the roll call online (M6-D4, M7-D33: 201 new, 200 existing) and keeps it on this phone with
 * its header and the clock offset read from the answer. The user is remembered for an offline
 * reload of the roll call routes only (M6-D6).
 */
export async function openAndStore(
  userId: string,
  signedIn: CurrentUserWithContexts | null,
  target: RollCallTarget,
) {
  // What this phone knew when the request left: anything a sync, an add or a removal writes
  // after this is newer than the answer, and is kept over it.
  const baseRevision = (await readRollCall(userId, target))?.revision ?? 0;
  const sentAt = Date.now();
  let opened;
  try {
    opened = await postOpening(target);
  } catch (error) {
    // The list of athletes leaves this phone; marks still queued or refused stay listed on the
    // screen with "Descartar".
    if (isGone(target, readApiError(error)?.code)) await forgetRollCall(userId, target);
    throw error;
  }
  const receivedAt = Date.now();
  // The header is part of the opening: a hanging read must not keep "Carregando…" either.
  const header =
    target.kind === 'training'
      ? await trainingHeader(target.assignmentId)
      : await eventHeader(target);
  await storeOpenedRollCall(
    userId,
    opened.data,
    header,
    clockOffsetFrom(opened.response, sentAt, receivedAt),
    baseRevision,
  );
  if (signedIn) await writeCachedUser(signedIn);
  return opened.data.id;
}

/**
 * The roll call of a cancelled or unchecked event day, only to look at: it is not kept on the phone,
 * so nothing can be marked on it without signal. `null` when the day was never opened.
 */
export async function readEventRollCall(
  userId: string,
  source: EventSource,
): Promise<StoredRollCall | null> {
  let session;
  try {
    ({ data: session } = await withTimeout((signal) =>
      getApiEventsByIdAttendanceByDate({
        path: { id: source.eventId, date: source.date },
        throwOnError: true,
        signal,
      }),
    ));
  } catch (error) {
    if (readApiError(error)?.code === 'attendance_not_open') return null;
    throw error;
  }
  return {
    userId,
    sessionId: session.id,
    source,
    header: await eventHeader(source),
    openedAt: session.openedAt,
    records: [...session.records].sort(byName),
    clockOffsetMs: 0,
    lastMarkedAt: null,
  };
}

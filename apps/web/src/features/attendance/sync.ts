import { getApiAuthMe, putApiAttendanceSessionsByIdRecords } from '@escolinha/api-client';
import { MAX_ATTENDANCE_MARKS_PER_BATCH } from '@escolinha/shared';
import { messageForError } from '@/features/auth/api-error';
import { withTimeout } from '@/lib/request-timeout';
import { clockOffsetFrom } from './clock';
import { forgetPastRollCalls } from './forget-past-roll-calls';
import { readMarks, type QueuedMark } from './offline-db';
import { applyBatchResult, failBatch, notifyQueueChanged, storeClockOffset } from './offline-queue';
import { targetOf, type RollCallTarget } from './source';

/**
 * - `idle`: nothing to send. `done`: every batch got an answer.
 * - `offline`: no network; `server_error`: a 5xx or an unexpected answer. Marks stay queued.
 * - `unauthorized`: the session ended (401). Marks stay queued for the same user's next login.
 * - `other_user`: the browser is signed in as someone else now; this user's marks are not sent.
 */
export type SyncOutcome =
  'idle' | 'done' | 'offline' | 'server_error' | 'unauthorized' | 'other_user';

export const NO_ACCESS_REASON = 'Você não tem mais acesso a esta chamada.';
const FAILED_REASON = 'Não foi possível enviar esta marcação.';

/** The latest tap of each athlete, oldest first: what the server needs to know. */
function latestPerAthlete(marks: QueuedMark[]): QueuedMark[] {
  const latest = new Map<string, QueuedMark>();
  for (const mark of marks) latest.set(mark.athleteId, mark);
  return [...latest.values()].sort((a, b) => a.id - b.id);
}

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    result.push(items.slice(start, start + size));
  }
  return result;
}

/** The 409s whose pt-BR message the API writes for "não enviadas" (M6-D7, M7-D34). */
const WHOLE_BATCH_CONFLICTS = [
  'attendance_month_closed',
  'event_attendance_disabled',
  'event_cancelled',
];

/** Answers the whole batch with the reason that every mark of it gets. */
function wholeBatchReason(status: number, error: unknown): string | null {
  if (status === 409) return messageForError(error, WHOLE_BATCH_CONFLICTS, FAILED_REASON);
  if (status === 404) return NO_ACCESS_REASON;
  if (status === 400) return FAILED_REASON;
  return null;
}

/**
 * Who the browser is signed in as right now, asked with no cache: the cookie may belong to
 * someone else since this screen loaded (another tab). Marks go only under their own author.
 */
async function signedInAs(userId: string): Promise<SyncOutcome | null> {
  // The header says the same as `cache` to proxies and to runtimes that ignore `cache`.
  const me = await withTimeout((signal) =>
    getApiAuthMe({ cache: 'no-store', headers: { 'Cache-Control': 'no-store' }, signal }),
  );
  if (!me.response) return 'offline';
  if (me.response.status === 401) return 'unauthorized';
  if (!me.data) return 'server_error';
  return me.data.id === userId ? null : 'other_user';
}

// Told which roll call the server answered about, so whoever counts it reads it again.

const answeredListeners = new Set<(target: RollCallTarget) => void>();

export function onMarksAnswered(listener: (target: RollCallTarget) => void): () => void {
  answeredListeners.add(listener);
  return () => answeredListeners.delete(listener);
}

function notifyAnswered([mark]: QueuedMark[]) {
  const target = mark && targetOf(mark);
  if (!target) return;
  for (const listener of [...answeredListeners]) listener(target);
}

async function sendSession(userId: string, sessionId: string, marks: QueuedMark[]) {
  for (const batch of chunks(latestPerAthlete(marks), MAX_ATTENDANCE_MARKS_PER_BATCH)) {
    const sentAt = Date.now();
    // A batch that timed out may have been applied anyway: resending it is safe because marks
    // are last-write-wins on `markedAt` (M6-D7), so the queue keeps it.
    const answer = await withTimeout((signal) =>
      putApiAttendanceSessionsByIdRecords({
        path: { id: sessionId },
        // `status: null` clears a mark (M6-D7).
        body: {
          records: batch.map(({ athleteId, status, markedAt }) => ({
            athleteId,
            status,
            markedAt,
          })),
        },
        signal,
      }),
    );
    const { response } = answer;
    if (!response) return 'offline';
    const offset = clockOffsetFrom(response, sentAt, Date.now());
    if (offset !== null) await storeClockOffset(userId, sessionId, offset);

    if (answer.data) {
      await applyBatchResult(userId, sessionId, batch, answer.data);
      notifyAnswered(batch);
      continue;
    }
    if (response.status === 401) return 'unauthorized';
    const reason = wholeBatchReason(response.status, answer.error);
    if (reason === null) return 'server_error';
    await failBatch(userId, batch, reason);
    notifyAnswered(batch);
  }
  return 'done';
}

async function sendQueue(userId: string): Promise<SyncOutcome> {
  const pending = (await readMarks(userId)).filter((mark) => mark.state === 'pending');
  if (pending.length === 0) return 'idle';
  const refused = await signedInAs(userId);
  if (refused) return refused;

  const bySession = new Map<string, QueuedMark[]>();
  for (const mark of pending) {
    bySession.set(mark.sessionId, [...(bySession.get(mark.sessionId) ?? []), mark]);
  }
  for (const [sessionId, marks] of bySession) {
    const outcome = await sendSession(userId, sessionId, marks);
    if (outcome !== 'done') return outcome;
  }
  return 'done';
}

/** One tab sends at a time (two tabs would only resend, but there is no need). */
function withTabLock<T>(userId: string, work: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) return work();
  return locks.request(`escolinha-attendance-sync-${userId}`, work);
}

// State of this tab's sync, read by the screens through `useSyncState`.

export interface SyncState {
  syncing: boolean;
  lastOutcome: SyncOutcome | null;
}
let state: SyncState = { syncing: false, lastOutcome: null };
const stateListeners = new Set<() => void>();

function setState(next: SyncState) {
  state = next;
  for (const listener of [...stateListeners]) listener();
}

export function getSyncState(): SyncState {
  return state;
}

export function onSyncStateChange(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => stateListeners.delete(listener);
}

let running: Promise<SyncOutcome> | null = null;
let again = false;
let syncUserId: string | null = null;

/**
 * Sends the queue of `userId` (M6-D6). A call while a sync runs asks for one more round after
 * it, so a tap made during a batch in flight is sent right after. Never throws.
 */
export function syncQueue(userId: string): Promise<SyncOutcome> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let outcome: SyncOutcome = 'idle';
    setState({ ...state, syncing: true });
    try {
      do {
        again = false;
        outcome = await withTabLock(userId, () => sendQueue(userId));
      } while (again && (outcome === 'done' || outcome === 'idle'));
    } catch {
      outcome = 'server_error';
    } finally {
      running = null;
      setState({ syncing: false, lastOutcome: outcome });
      notifyQueueChanged();
    }
    // What the answers just cleared leaves no use for a past roll call (never throws). It comes
    // after the round is over, so a call made meanwhile starts a round of its own.
    await forgetPastRollCalls();
    return outcome;
  })();
  return running;
}

/** The signed-in user whose queue this tab sends; set by the app shell, null when signed out. */
export function setSyncUser(userId: string | null) {
  syncUserId = userId;
  if (userId === null) setState({ syncing: false, lastOutcome: null });
}

/** Sends the queue now if a signed-in user is known (a tap, the `online` event, the timer…). */
export function requestSync(): Promise<SyncOutcome> {
  return syncUserId === null ? Promise.resolve('idle') : syncQueue(syncUserId);
}

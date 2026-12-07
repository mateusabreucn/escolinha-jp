import {
  getApiAssignmentsById,
  postApiAssignmentsByIdAttendance,
  type AssignmentDetail,
  type CurrentUserWithContexts,
} from '@escolinha/api-client';
import { attendanceStatusLabel, type AttendanceStatus } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { isNetworkFailure, messageForError, readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { withTimeout } from '@/lib/request-timeout';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import {
  SCHEDULED_NOT_FOUND,
  longDay,
  targetName,
  timeRange,
  weekOfDay,
} from '@/features/trainings/assignment-labels';
import { AddAthleteDialog, RemoveAthleteDialog } from './athlete-dialogs';
import { clockOffsetFrom } from './clock';
import {
  NEVER_OPENED_OFFLINE,
  MONTH_CLOSED,
  OFFLINE_SAVE_STATE,
  OPEN_ERROR,
  ROLL_CALL_MESSAGE_CODES,
  ROLL_CALL_TITLE,
  SAVED,
  SAVING,
  discardMarkLabel,
  failedCount,
  lastChangeDay,
  pendingCount,
} from './labels';
import {
  forgetRollCall,
  readRollCallByAssignment,
  writeCachedUser,
  type AttendanceMark,
  type QueuedMark,
  type RollCallHeader,
  type StoredRecord,
  type StoredRollCall,
} from './offline-db';
import { discardMark, queueTaps, storeOpenedRollCall } from './offline-queue';
import { rollCallQueryKey } from './query-keys';
import { shortMoment } from './report-labels';
import { RollCallRow, type RowView } from './roll-call-row';
import { requestSync } from './sync';
import { useOnline, useQueuedMarks, useStoredRollCall, useSyncState } from './use-offline-queue';
import { useRollCallMonth } from './use-roll-call-month';

const linkClass =
  'flex min-h-11 items-center self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

function headerOf(detail: AssignmentDetail): RollCallHeader {
  return {
    title: detail.training.title,
    targetName: targetName(detail.target),
    date: detail.date,
    startTime: detail.startTime,
    endTime: detail.endTime,
    locationName: detail.location?.name ?? null,
  };
}

/**
 * Opens the roll call online (M6-D4: 201 new, 200 existing) and keeps it on this phone with the
 * training's header and the clock offset read from the answer. The user is remembered for an
 * offline reload of this route only (M6-D6).
 */
async function openAndStore(
  userId: string,
  signedIn: CurrentUserWithContexts | null,
  assignmentId: string,
) {
  // What this phone knew when the request left: anything a sync, an add or a removal writes
  // after this is newer than the answer, and is kept over it.
  const baseRevision = (await readRollCallByAssignment(userId, assignmentId))?.revision ?? 0;
  const sentAt = Date.now();
  let opened;
  try {
    // Both throw the API's error body, or the `TypeError` (`TimeoutError`) of a request that got
    // no answer (in time).
    opened = await withTimeout((signal) =>
      postApiAssignmentsByIdAttendance({ path: { id: assignmentId }, throwOnError: true, signal }),
    );
  } catch (error) {
    // No longer managed (or gone): the list of athletes leaves this phone; marks still queued or
    // refused stay listed on the screen with "Descartar".
    if (readApiError(error)?.code === 'assignment_not_found') {
      await forgetRollCall(userId, assignmentId);
    }
    throw error;
  }
  const receivedAt = Date.now();
  // The header is part of the opening: a hanging read must not keep "Carregando…" either.
  const detail = await withTimeout((signal) =>
    getApiAssignmentsById({ path: { id: assignmentId }, throwOnError: true, signal }),
  );
  await storeOpenedRollCall(
    userId,
    opened.data,
    headerOf(detail.data),
    clockOffsetFrom(opened.response, sentAt, receivedAt),
    baseRevision,
  );
  if (signedIn) await writeCachedUser(signedIn);
  return opened.data.id;
}

/** What the effective status counts as on screen (M6-D15), with the taps still queued. */
function countedAs(view: RowView): AttendanceMark {
  if (view.shown === 'present') return 'present';
  if (view.shown === 'excused' || view.record.justification === 'accepted') return 'excused';
  return view.shown;
}

function Counters({ views }: { views: RowView[] }) {
  const tally: Record<AttendanceStatus | 'none', number> = {
    present: 0,
    absent: 0,
    excused: 0,
    none: 0,
  };
  for (const view of views) tally[countedAs(view) ?? 'none'] += 1;
  const items: [string, number][] = [
    ['Presentes', tally.present],
    ['Faltas', tally.absent],
    ['Justificados', tally.excused],
    ['Sem marcação', tally.none],
  ];
  return (
    <dl role="group" aria-label="Contagem" className="grid grid-cols-4 gap-2 text-center">
      {items.map(([term, value]) => (
        <div key={term} className="flex flex-col rounded-md bg-muted px-1 py-2">
          <dt className="text-xs text-muted-foreground">{term}</dt>
          <dd className="font-display text-2xl font-bold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function SaveState({ text, tone }: { text: string; tone: 'ok' | 'wait' | 'error' }) {
  return (
    <p
      role="status"
      data-testid="save-state"
      className={
        tone === 'error'
          ? 'text-sm font-semibold text-danger'
          : tone === 'ok'
            ? 'text-sm font-semibold text-success'
            : 'text-sm font-semibold text-foreground'
      }
    >
      {text}
    </p>
  );
}

const WAITING_REASON = 'Aguardando envio.';

/**
 * "Não enviadas": refused marks with their reason, and, where the roll call cannot be shown any
 * more, the marks still waiting too. Each can be discarded; none is dropped silently (M6-D7).
 */
function NotSent({ marks }: { marks: QueuedMark[] }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-2 rounded-lg border border-danger p-3"
    >
      <h2 id={id} className="text-lg font-semibold">
        Não enviadas
      </h2>
      <p className="text-sm text-muted-foreground">
        Estas marcações ainda não foram gravadas. Confira e marque de novo se precisar.
      </p>
      <ul className="flex flex-col gap-2">
        {marks.map((mark) => (
          <li
            key={mark.id}
            className="flex flex-wrap items-center gap-2 border-t border-border pt-2"
          >
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="break-words font-medium">
                {mark.fullName}: {attendanceStatusLabel(mark.status)}
              </span>
              <span className={mark.state === 'failed' ? 'text-sm text-danger' : 'text-sm'}>
                {mark.reason ?? WAITING_REASON}
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              aria-label={discardMarkLabel(mark.fullName)}
              onClick={() => void discardMark(mark.id)}
            >
              Descartar
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function OfflineHelp() {
  return (
    <details className="rounded-md border border-border p-3 text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center font-medium">
        Como funciona sem internet
      </summary>
      <div className="flex flex-col gap-2 text-muted-foreground">
        <p>
          Depois de aberta com internet, a chamada funciona sem sinal. Cada marcação fica guardada
          neste aparelho e é enviada sozinha quando a internet voltar.
        </p>
        <p>
          Celular perdido ou quebrado, ou dados do navegador apagados: as marcações ainda não
          enviadas se perdem.
        </p>
        <p>No iPhone, isso só funciona bem com o app instalado na tela de início.</p>
      </div>
    </details>
  );
}

function rowViews(rollCall: StoredRollCall, pending: QueuedMark[]): RowView[] {
  const latest = new Map<string, QueuedMark>();
  for (const mark of pending) latest.set(mark.athleteId, mark);
  return rollCall.records.map((record: StoredRecord) => {
    const queued = latest.get(record.athleteId);
    return {
      record,
      shown: queued ? queued.status : record.status,
      pending: queued !== undefined,
    };
  });
}

function RollCallScreen({
  rollCall,
  userId,
  canWriteOnline,
}: {
  rollCall: StoredRollCall;
  userId: string;
  canWriteOnline: boolean;
}) {
  const marks = (useQueuedMarks(userId) ?? []).filter(
    (mark) => mark.sessionId === rollCall.sessionId,
  );
  const pending = marks.filter((mark) => mark.state === 'pending');
  const failed = marks.filter((mark) => mark.state === 'failed');
  const sync = useSyncState();
  const [dialog, setDialog] = useState<{ kind: 'add' } | { kind: 'remove'; view: RowView } | null>(
    null,
  );
  const [storeError, setStoreError] = useState(false);
  const views = rowViews(rollCall, pending);
  const session = { userId, sessionId: rollCall.sessionId };
  const { header } = rollCall;
  const month = useRollCallMonth(header.date, rollCall.clockOffsetMs, failed.length);
  const dialogProps = {
    session: { ...session, assignmentId: rollCall.assignmentId },
    monthClosed: month.closed,
    onMonthRefused: month.refetch,
    onClose: () => setDialog(null),
  };

  async function queue(taps: { athleteId: string; fullName: string; status: AttendanceMark }[]) {
    try {
      await queueTaps(userId, rollCall.sessionId, taps);
      setStoreError(false);
    } catch {
      setStoreError(true);
      return;
    }
    void requestSync();
  }

  let save: { text: string; tone: 'ok' | 'wait' | 'error' };
  if (pending.length > 0) {
    const offline = !canWriteOnline || (sync.lastOutcome === 'offline' && !sync.syncing);
    if (offline) save = { text: OFFLINE_SAVE_STATE, tone: 'wait' };
    else if (sync.syncing) save = { text: SAVING, tone: 'wait' };
    else save = { text: pendingCount(pending.length), tone: 'wait' };
  } else if (failed.length > 0) {
    save = { text: failedCount(failed.length), tone: 'error' };
  } else {
    save = { text: SAVED, tone: 'ok' };
  }

  const unmarked = views.filter((view) => view.shown === null);
  const place = [timeRange(header), header.locationName ?? 'Sem local'].join(' · ');

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{ROLL_CALL_TITLE}</h1>
        <p className="break-words text-lg font-semibold text-primary">{header.title}</p>
        <p>{header.targetName}</p>
        <p className="text-sm text-muted-foreground">{longDay(header.date)}</p>
        <p className="text-sm text-muted-foreground">{place}</p>
        {month.closed ? (
          <p className="text-sm font-semibold">{MONTH_CLOSED}</p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Pode ser alterada até{' '}
            {month.reopenedUntil ? shortMoment(month.reopenedUntil) : lastChangeDay(header.date)}.
          </p>
        )}
      </div>
      <SaveState {...save} />
      {storeError && (
        <p role="alert" className="text-sm font-medium text-danger">
          Não foi possível guardar a marcação neste aparelho. Tente de novo.
        </p>
      )}
      <Counters views={views} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          disabled={month.closed || unmarked.length === 0}
          onClick={() =>
            void queue(
              unmarked.map(({ record }) => ({
                athleteId: record.athleteId,
                fullName: record.fullName,
                status: 'present',
              })),
            )
          }
        >
          Marcar todos presentes
        </Button>
        {canWriteOnline && (
          <Button
            type="button"
            variant="outline"
            disabled={month.closed}
            onClick={() => setDialog({ kind: 'add' })}
          >
            Incluir atleta
          </Button>
        )}
      </div>
      {failed.length > 0 && <NotSent marks={failed} />}
      {views.length === 0 ? (
        <p>Ninguém nesta chamada.</p>
      ) : (
        <ul aria-label="Atletas da chamada" className="flex flex-col">
          {views.map((view) => (
            <RollCallRow
              key={view.record.athleteId}
              view={view}
              canRemove={canWriteOnline}
              locked={month.closed}
              onMark={(status) =>
                void queue([
                  { athleteId: view.record.athleteId, fullName: view.record.fullName, status },
                ])
              }
              onRemove={() => setDialog({ kind: 'remove', view })}
            />
          ))}
        </ul>
      )}
      <OfflineHelp />
      <Link to={`/semana?week=${weekOfDay(header.date)}`} className={linkClass}>
        Voltar à semana
      </Link>
      {dialog?.kind === 'add' && <AddAthleteDialog {...dialogProps} />}
      {dialog?.kind === 'remove' && (
        <RemoveAthleteDialog
          {...dialogProps}
          athlete={dialog.view.record}
          queuedMarks={
            marks.filter((mark) => mark.athleteId === dialog.view.record.athleteId).length
          }
        />
      )}
    </>
  );
}

function RollCall({
  user,
  offline,
  assignmentId,
}: {
  user: CurrentUserWithContexts;
  offline: boolean;
  assignmentId: string;
}) {
  const online = useOnline();
  const stored = useStoredRollCall(user.id, assignmentId);
  // Only a user the API just confirmed is remembered, never the cached one.
  const signedIn = offline ? null : user;
  const opening = useQuery({
    queryKey: rollCallQueryKey(user.id, assignmentId),
    queryFn: () => openAndStore(user.id, signedIn, assignmentId),
    retry: false,
    // Offline the request must still be tried: its failure is what shows the stored copy.
    networkMode: 'always',
  });

  useEffect(() => {
    // Pending marks must survive storage pressure (M6-D6); the browser may say no.
    void navigator.storage?.persist?.().catch(() => false);
  }, []);

  const apiError = readApiError(opening.error);
  const refused =
    apiError !== null && (ROLL_CALL_MESSAGE_CODES as readonly string[]).includes(apiError.code);

  // Marks this phone holds for this training, shown when the roll call itself cannot be.
  const unsent = (useQueuedMarks(user.id) ?? []).filter(
    (mark) => mark.assignmentId === assignmentId,
  );
  const unsentList = unsent.length > 0 ? <NotSent marks={unsent} /> : null;

  let body: ReactNode;
  if (apiError?.code === 'assignment_not_found') {
    body = (
      <div className="flex flex-col items-start gap-3">
        <p>{SCHEDULED_NOT_FOUND}</p>
        {unsentList}
        <Link to="/semana" className={linkClass}>
          Voltar à semana
        </Link>
      </div>
    );
  } else if (refused) {
    body = (
      <>
        <p role="alert">{messageForError(opening.error, ROLL_CALL_MESSAGE_CODES, OPEN_ERROR)}</p>
        {unsentList}
      </>
    );
  } else if (stored) {
    body = (
      <RollCallScreen rollCall={stored} userId={user.id} canWriteOnline={online && !offline} />
    );
  } else if (stored === undefined || opening.isPending) {
    body = <LoadingNote />;
  } else if (isNetworkFailure(opening.error)) {
    body = (
      <>
        <p role="alert">{NEVER_OPENED_OFFLINE}</p>
        {unsentList}
      </>
    );
  } else {
    body = (
      <>
        <RetryNote message={OPEN_ERROR} onRetry={() => void opening.refetch()} />
        {unsentList}
      </>
    );
  }

  return <div className="mx-auto flex max-w-2xl flex-col gap-4">{body}</div>;
}

/**
 * `/chamada/:assignmentId` (M6 spec §4.2): the roll call of a scheduled training, made to work
 * without signal once opened (M6-D6). Every tap goes to this phone's queue first; the screen says
 * "Salvo" only when the server confirmed every mark of the session.
 */
export function RollCallPage() {
  const { assignmentId = '' } = useParams();
  const { user, offline } = useCurrentActor();
  if (!user) return <LoadingNote />;
  return (
    <RollCall
      key={`${user.id}:${assignmentId}`}
      user={user}
      offline={offline}
      assignmentId={assignmentId}
    />
  );
}

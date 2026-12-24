import type { CurrentUserWithContexts } from '@escolinha/api-client';
import { attendanceStatusLabel, type AttendanceStatus } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Page } from '@/components/ui/page';
import type { BackLink } from '@/components/ui/page-header';
import { isNetworkFailure, messageForError, readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import {
  SCHEDULED_NOT_FOUND,
  longDay,
  timeRange,
  weekOfDay,
} from '@/features/trainings/assignment-labels';
import { AddAthleteDialog, RemoveAthleteDialog } from './athlete-dialogs';
import { dayCountLabels, UNMARKED_COUNT_LABEL } from './day-count-labels';
import { keepOnScreen } from './forget-past-roll-calls';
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
import type { AttendanceMark, QueuedMark, StoredRecord, StoredRollCall } from './offline-db';
import { discardMark, queueTaps } from './offline-queue';
import { isEventRefusal, isGone, openAndStore, readEventRollCall } from './open-roll-call';
import { rollCallQueryKey } from './query-keys';
import { moment } from './report-labels';
import { RollCallRow, type RowView } from './roll-call-row';
import { isOfTarget, targetKey, type EventSource, type RollCallTarget } from './source';
import { requestSync } from './sync';
import { useOnline, useQueuedMarks, useStoredRollCall, useSyncState } from './use-offline-queue';
import { useRollCallMonth } from './use-roll-call-month';

function backTo(target: RollCallTarget, date?: string): BackLink {
  if (target.kind === 'event') {
    return { to: `/eventos/${target.eventId}?aba=chamada`, label: 'Voltar ao evento' };
  }
  return { to: date ? `/semana?week=${weekOfDay(date)}` : '/semana', label: 'Voltar à semana' };
}

/** The page while there is no roll call to show: loading, refused or gone. */
function Frame({ back, children }: { back?: BackLink; children: ReactNode }) {
  return (
    <Page title={ROLL_CALL_TITLE} back={back}>
      {children}
    </Page>
  );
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
    [dayCountLabels.present, tally.present],
    [dayCountLabels.absent, tally.absent],
    [dayCountLabels.excused, tally.excused],
    [UNMARKED_COUNT_LABEL, tally.none],
  ];
  return (
    <dl role="group" aria-label="Contagem" className="grid grid-cols-4 gap-2 text-center md:w-96">
      {items.map(([term, value]) => (
        <div key={term} className="flex min-w-0 flex-col rounded-md bg-muted px-0.5 py-2 md:py-1">
          <dt className="text-xs text-muted-foreground wrap-anywhere">{term}</dt>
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
              variant="secondary"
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
  target,
  userId,
  canWriteOnline,
  refusal,
  onRefusedMarks,
}: {
  rollCall: StoredRollCall;
  target: RollCallTarget;
  userId: string;
  canWriteOnline: boolean;
  /** Why the event takes no changes now: the roll call is only shown. */
  refusal?: string;
  /** Marks were refused: whoever opened the roll call asks again whether it still takes them. */
  onRefusedMarks?: () => void;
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
  const locked = month.closed || refusal !== undefined;
  const canChangeList = canWriteOnline && refusal === undefined;
  useEffect(() => {
    if (failed.length > 0) onRefusedMarks?.();
  }, [failed.length]);
  // A sync that ends under this screen never takes its roll call off the phone.
  useEffect(() => keepOnScreen(userId, rollCall.sessionId), [userId, rollCall.sessionId]);
  const dialogProps = {
    session: { ...session, target },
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
  const location = header.locationName ?? 'Sem local';
  // An event day has no times of its own (M7 spec §4.2).
  const place = target.kind === 'event' ? location : `${timeRange(header)} · ${location}`;

  return (
    <Page
      title={ROLL_CALL_TITLE}
      back={backTo(target, header.date)}
      description={
        <div className="flex flex-col gap-0.5">
          <p className="text-lg font-semibold text-primary [overflow-wrap:anywhere] md:text-base">
            {header.title}
          </p>
          <div className="flex flex-col md:flex-row md:flex-wrap md:gap-x-3">
            <p className="text-foreground">{header.targetName}</p>
            <p>{longDay(header.date)}</p>
            <p>{place}</p>
          </div>
          {refusal === undefined &&
            (month.closed ? (
              <p className="font-semibold text-foreground">{MONTH_CLOSED}</p>
            ) : (
              <p>
                Pode ser alterada até{' '}
                {month.reopenedUntil ? moment(month.reopenedUntil) : lastChangeDay(header.date)}.
              </p>
            ))}
        </div>
      }
      actions={
        <>
          {canChangeList && (
            <Button
              type="button"
              variant="secondary"
              disabled={month.closed}
              onClick={() => setDialog({ kind: 'add' })}
            >
              Incluir atleta
            </Button>
          )}
          <Button
            type="button"
            disabled={locked || unmarked.length === 0}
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
        </>
      }
      toolbar={
        <div className="flex w-full flex-col gap-2 md:flex-row-reverse md:items-center md:justify-end md:gap-6">
          {/* A roll call only shown has nothing to call "Salvo". */}
          {(refusal === undefined || save.tone !== 'ok') && <SaveState {...save} />}
          <Counters views={views} />
        </div>
      }
    >
      {refusal !== undefined && (
        <p role="alert" className="text-sm font-semibold">
          {refusal}
        </p>
      )}
      {storeError && (
        <p role="alert" className="text-sm font-medium text-danger">
          Não foi possível guardar a marcação neste aparelho. Tente de novo.
        </p>
      )}
      {failed.length > 0 && <NotSent marks={failed} />}
      {views.length === 0 ? (
        <p>Ninguém nesta chamada.</p>
      ) : (
        <ul
          aria-label="Atletas da chamada"
          // Read down the first column and then the second, as on paper.
          className="flex flex-col xl:block xl:columns-2 xl:gap-x-12 xl:*:break-inside-avoid"
        >
          {views.map((view) => (
            <RollCallRow
              key={view.record.athleteId}
              view={view}
              canRemove={canChangeList}
              locked={locked}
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
    </Page>
  );
}

/**
 * A cancelled or unchecked event day: its marks stay readable (M7-D35), with the reason on top. The
 * marks this phone could not send are listed too.
 */
function RefusedEventRollCall({
  userId,
  source,
  refusal,
  fallback,
}: {
  userId: string;
  source: EventSource;
  refusal: string;
  /** Shown when there is no roll call to look at. */
  fallback: ReactNode;
}) {
  const query = useQuery({
    queryKey: [...rollCallQueryKey(userId, targetKey(source)), 'read'],
    queryFn: () => readEventRollCall(userId, source),
    retry: false,
  });
  // The refused marks come from the offline database: the screen is shown with them, never
  // locked first and listing them a moment later.
  const marksRead = useQueuedMarks(userId) !== undefined;
  if (query.isPending || !marksRead) {
    return (
      <Frame back={backTo(source)}>
        <LoadingNote />
      </Frame>
    );
  }
  if (!query.data) return fallback;
  return (
    <RollCallScreen
      rollCall={query.data}
      target={source}
      userId={userId}
      canWriteOnline={false}
      refusal={refusal}
    />
  );
}

function RollCall({
  user,
  offline,
  target,
}: {
  user: CurrentUserWithContexts;
  offline: boolean;
  target: RollCallTarget;
}) {
  const online = useOnline();
  const stored = useStoredRollCall(user.id, target);
  // Only a user the API just confirmed is remembered, never the cached one.
  const signedIn = offline ? null : user;
  const opening = useQuery({
    queryKey: rollCallQueryKey(user.id, targetKey(target)),
    queryFn: () => openAndStore(user.id, signedIn, target),
    retry: false,
    // Offline the request must still be tried: its failure is what shows the stored copy.
    networkMode: 'always',
  });

  useEffect(() => {
    // Pending marks must survive storage pressure (M6-D6); the browser may say no.
    void navigator.storage?.persist?.().catch(() => false);
  }, []);

  const apiError = readApiError(opening.error);
  const gone = isGone(target, apiError?.code);
  const refused =
    apiError !== null && (ROLL_CALL_MESSAGE_CODES as readonly string[]).includes(apiError.code);

  // Marks this phone holds for this roll call, shown when the roll call itself cannot be.
  const unsent = (useQueuedMarks(user.id) ?? []).filter((mark) => isOfTarget(mark, target));
  const unsentList = unsent.length > 0 ? <NotSent marks={unsent} /> : null;
  const refusalMessage = () => messageForError(opening.error, ROLL_CALL_MESSAGE_CODES, OPEN_ERROR);
  const refusalNote = () => (
    <>
      <p role="alert">{refusalMessage()}</p>
      {unsentList}
    </>
  );

  let body: ReactNode;
  let back = backTo(target);
  if (gone) {
    if (target.kind === 'event') back = { to: '/eventos', label: 'Voltar aos eventos' };
    body = (
      <>
        <p>
          {target.kind === 'training' ? SCHEDULED_NOT_FOUND : (apiError?.message ?? OPEN_ERROR)}
        </p>
        {unsentList}
      </>
    );
  } else if (target.kind === 'event' && isEventRefusal(apiError?.code)) {
    return (
      <RefusedEventRollCall
        userId={user.id}
        source={target}
        refusal={refusalMessage()}
        fallback={<Frame back={back}>{refusalNote()}</Frame>}
      />
    );
  } else if (refused) {
    body = refusalNote();
  } else if (stored) {
    return (
      <RollCallScreen
        rollCall={stored}
        target={target}
        userId={user.id}
        canWriteOnline={online && !offline}
        onRefusedMarks={
          // The event may have been cancelled or unchecked since it was opened.
          target.kind === 'event' ? () => void opening.refetch({ cancelRefetch: false }) : undefined
        }
      />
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

  return <Frame back={back}>{body}</Frame>;
}

function RollCallRoute({ target }: { target: RollCallTarget }) {
  const { user, offline } = useCurrentActor();
  if (!user) {
    return (
      <Frame>
        <LoadingNote />
      </Frame>
    );
  }
  return (
    <RollCall
      key={`${user.id}:${targetKey(target)}`}
      user={user}
      offline={offline}
      target={target}
    />
  );
}

/**
 * `/chamada/:assignmentId` (M6 spec §4.2): the roll call of a scheduled training, made to work
 * without signal once opened (M6-D6). Every tap goes to this phone's queue first; the screen says
 * "Salvo" only when the server confirmed every mark of the session.
 */
export function RollCallPage() {
  const { assignmentId = '' } = useParams();
  return <RollCallRoute target={{ kind: 'training', assignmentId }} />;
}

/** `/chamada/evento/:eventId/:date` (M7-D34): the same screen for one day of an event. */
export function EventRollCallPage() {
  const { eventId = '', date = '' } = useParams();
  return <RollCallRoute target={{ kind: 'event', eventId, date }} />;
}

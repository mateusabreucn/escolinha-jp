import {
  getApiAthletesByIdAttendanceOptions,
  type AthleteAttendanceMonth,
  type AthleteAttendanceSession,
} from '@escolinha/api-client';
import {
  ATTENDANCE_STATUSES,
  attendanceStatusLabel,
  attendanceStatusLabels,
  type AttendanceStatus,
} from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, TriangleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Badge, LoadingNote, RetryNote, StatusNote } from '@/features/groups/ui-parts';
import { dayHeading, timeRange } from '@/features/trainings/assignment-labels';
import { isDenied } from './denied';
import { JustificationDialog } from './justification-dialog';
import { SEND_JUSTIFICATION, SENT_ACCEPTED, SENT_PENDING } from './justification-labels';
import { JustificationList } from './justification-list';
import {
  BELOW_THRESHOLD,
  INDIVIDUAL_TRAINING,
  MONTH_DENIED,
  MONTH_EMPTY,
  MONTH_ERROR,
  PENDING_JUSTIFICATION,
} from './labels';
import { currentMonth, monthFromAddress, monthTitle, shiftMonth } from './month-labels';

const statusTones: Record<AttendanceStatus, 'neutral' | 'accent' | 'danger'> = {
  present: 'neutral',
  absent: 'danger',
  excused: 'accent',
};

/** A status in words (M6-2), with a tone that only helps. */
function StatusBadge({ status }: { status: AttendanceStatus | null }) {
  return (
    <Badge tone={status === null ? 'neutral' : statusTones[status]}>
      {attendanceStatusLabel(status)}
    </Badge>
  );
}

function MonthNavigator({
  month,
  current,
  onChange,
}: {
  month: string;
  current: string;
  onChange: (month: string) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Button
        type="button"
        variant="outline"
        aria-label="Mês anterior"
        className="min-w-11"
        onClick={() => onChange(shiftMonth(month, -1))}
      >
        <ChevronLeft aria-hidden className="size-5" />
      </Button>
      <h2 aria-live="polite" className="min-w-0 text-center text-lg font-semibold">
        {monthTitle(month)}
      </h2>
      <Button
        type="button"
        variant="outline"
        aria-label="Próximo mês"
        className="min-w-11"
        disabled={month >= current}
        onClick={() => onChange(shiftMonth(month, 1))}
      >
        <ChevronRight aria-hidden className="size-5" />
      </Button>
    </div>
  );
}

function Summary({ summary }: { summary: AthleteAttendanceMonth['summary'] }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-display text-5xl font-bold text-primary">
          {summary.percentage === null ? '—' : `${summary.percentage}%`}
        </span>
        <span className="text-sm text-muted-foreground">
          {summary.percentage === null ? 'sem percentual neste mês' : 'de frequência no mês'}
        </span>
      </p>
      <dl role="group" aria-label="Dias no mês" className="grid grid-cols-3 gap-2 text-center">
        {ATTENDANCE_STATUSES.map((status) => (
          <div key={status} className="flex min-w-0 flex-col rounded-md bg-muted px-1 py-2">
            <dt className="text-xs text-muted-foreground">{attendanceStatusLabels[status]}</dt>
            <dd className="font-display text-2xl font-bold">{summary[status]}</dd>
          </div>
        ))}
      </dl>
      {summary.belowThreshold && (
        <p className="flex items-start gap-2 rounded-md border border-danger p-3 text-sm font-medium">
          <TriangleAlert aria-hidden className="size-5 shrink-0 text-danger" />
          {BELOW_THRESHOLD}
        </p>
      )}
    </div>
  );
}

function SessionLine({ session }: { session: AthleteAttendanceSession }) {
  return (
    <li className="flex flex-col gap-1 border-t border-border pt-2 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="min-w-0 wrap-anywhere font-medium">{session.training.title}</span>{' '}
        <StatusBadge status={session.effectiveStatus} />
      </div>
      <span className="flex flex-wrap gap-x-3 text-muted-foreground">
        <span className="min-w-0 wrap-anywhere">{session.group?.name ?? INDIVIDUAL_TRAINING}</span>{' '}
        <span>{timeRange(session)}</span>
      </span>
      {(session.note !== null || session.justification === 'pending') && (
        <span className="flex flex-wrap gap-2">
          {session.note !== null && <Badge>{session.note}</Badge>}{' '}
          {session.justification === 'pending' && <Badge>{PENDING_JUSTIFICATION}</Badge>}
        </span>
      )}
    </li>
  );
}

function Days({ days }: { days: AthleteAttendanceMonth['days'] }) {
  if (days.length === 0) return <p>{MONTH_EMPTY}</p>;
  return (
    <ul aria-label="Dias do mês" className="flex flex-col gap-3">
      {days.map((day) => {
        const heading = dayHeading(day.date);
        return (
          <li
            key={day.date}
            aria-label={heading}
            className="flex flex-col gap-2 rounded-lg border border-border p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold">{heading}</h3>
              <span role="group" aria-label="Situação do dia">
                <StatusBadge status={day.status} />
              </span>
            </div>
            <ul className="flex flex-col gap-2">
              {day.sessions.map((session) => (
                <SessionLine key={session.sessionId} session={session} />
              ))}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * One athlete's attendance (M6 spec §4.2): the month (`?mes=YYYY-MM`) with its percentage and days,
 * "Enviar justificativa" and the justifications. It is the "Frequência" tab of "Minha área" and of
 * the athlete profile. Hiding the button is a convenience; the API checks every request.
 */
export function AthleteAttendance({
  athleteId,
  canSubmit,
}: {
  athleteId: string;
  canSubmit: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const current = currentMonth();
  const month = monthFromAddress(params.get('mes'), current);
  const query = useQuery({
    ...getApiAthletesByIdAttendanceOptions({ path: { id: athleteId }, query: { month } }),
    retry: false,
    // A roll call may have been taken since this tab was last open.
    refetchOnMount: 'always',
  });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  if (query.isError && isDenied(query.error)) return <p role="alert">{MONTH_DENIED}</p>;

  let body: ReactNode;
  if (query.data === undefined) {
    body = query.isError ? (
      <RetryNote message={MONTH_ERROR} onRetry={() => void query.refetch()} />
    ) : (
      <LoadingNote />
    );
  } else {
    body = (
      <>
        <Summary summary={query.data.summary} />
        <Days days={query.data.days} />
      </>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      {canSubmit && (
        <Button
          type="button"
          className="w-full sm:w-auto sm:self-start"
          onClick={() => {
            setSent(null);
            setSending(true);
          }}
        >
          {SEND_JUSTIFICATION}
        </Button>
      )}
      {sent && <StatusNote>{sent}</StatusNote>}
      <MonthNavigator
        month={month}
        current={current}
        onChange={(value) => setParams({ aba: 'frequencia', mes: value }, { replace: true })}
      />
      {body}
      <JustificationList athleteId={athleteId} />
      {sending && (
        <JustificationDialog
          athleteId={athleteId}
          onClose={() => setSending(false)}
          onSent={(justification) => {
            setSending(false);
            setSent(justification.status === 'accepted' ? SENT_ACCEPTED : SENT_PENDING);
          }}
        />
      )}
    </div>
  );
}

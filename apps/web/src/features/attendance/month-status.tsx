import { getApiAttendanceMonthsByMonthOptions, type AttendanceMonth } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { DecidedAfterClose, Reopenings } from './month-changes';
import {
  CloseDialog,
  ReopenDialog,
  type MonthActionHandlers,
  type MonthOutcome,
} from './month-dialogs';
import { monthName } from './month-labels';
import { isDenied } from './denied';
import { dayAndMonth, MONTH_STATUS_ERROR, moment, REPORT_DENIED } from './report-labels';
import { useInvalidateAttendance } from './use-invalidate-attendance';

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The line under the status: when an open month closes, or a reopened one closes again. */
function statusLine(view: AttendanceMonth): string | null {
  if (view.status === 'open') return `O mês fecha em ${dayAndMonth(view.closeDate)} às 23:59.`;
  if (view.status === 'closed') return null;
  const active = view.reopenings.find((reopening) => reopening.active);
  return active ? `O mês fecha de novo em ${moment(active.closesAt)}.` : null;
}

const statusTitles: Record<AttendanceMonth['status'], string> = {
  open: 'Mês aberto',
  closed: 'Mês fechado',
  reopened: 'Mês reaberto',
};

function StatusHeader({
  view,
  canReopen,
  canClose,
  onReopen,
  onClose,
}: {
  view: AttendanceMonth;
  canReopen: boolean;
  canClose: boolean;
  onReopen: () => void;
  onClose: () => void;
}) {
  const line = statusLine(view);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={view.status === 'open' ? 'neutral' : 'accent'}>
          {statusTitles[view.status]}
        </Badge>
        {line && <p className="text-sm">{line}</p>}
      </div>
      {view.status === 'closed' && canReopen && (
        <Button
          type="button"
          variant="secondary"
          className="w-full sm:w-auto sm:self-start"
          onClick={onReopen}
        >
          Reabrir mês
        </Button>
      )}
      {view.status === 'reopened' && canClose && (
        <Button
          type="button"
          variant="secondary"
          className="w-full sm:w-auto sm:self-start"
          onClick={onClose}
        >
          Fechar mês
        </Button>
      )}
    </div>
  );
}

/**
 * The situation of the month on screen (M6-D11, D12): open, closed or reopened, who may reopen or
 * close it, each reopening with its changes, and the decisions made after the close. Whatever the
 * API says about the month is what is shown: the screen works out nothing about dates.
 */
export function MonthStatus({
  month,
  canReopen,
  canClose,
}: {
  month: string;
  canReopen: boolean;
  canClose: boolean;
}) {
  const query = useQuery({
    ...getApiAttendanceMonthsByMonthOptions({ path: { month } }),
    retry: false,
    // A month may have been reopened or closed since this screen was last open.
    refetchOnMount: 'always',
  });
  const [dialog, setDialog] = useState<{ kind: 'reopen' | 'close'; month: string } | null>(null);
  const invalidate = useInvalidateAttendance();

  // The answer may arrive after the month on screen changed: it names its own month then.
  const shown = useRef(month);
  useEffect(() => {
    shown.current = month;
  }, [month]);

  function announce(result: MonthOutcome) {
    if (result.ok) return void toast.success(result.message);
    toast.error(
      result.month === shown.current
        ? result.message
        : `${capital(monthName(result.month))}: ${result.message}`,
    );
  }

  const handlers: MonthActionHandlers = {
    onSettled: (result) => {
      // Only the dialog of that month closes: another one may have been opened meanwhile.
      setDialog((open) => (open?.month === result.month ? null : open));
      announce(result);
      void invalidate();
    },
    onFailed: announce,
  };

  let body: ReactNode;
  if (query.isError && isDenied(query.error)) {
    body = <p role="alert">{REPORT_DENIED}</p>;
  } else if (query.data === undefined) {
    body = query.isError ? (
      <RetryNote message={MONTH_STATUS_ERROR} onRetry={() => void query.refetch()} />
    ) : (
      <LoadingNote />
    );
  } else {
    body = (
      <>
        <StatusHeader
          view={query.data}
          canReopen={canReopen}
          canClose={canClose}
          onReopen={() => {
            setDialog({ kind: 'reopen', month });
          }}
          onClose={() => {
            setDialog({ kind: 'close', month });
          }}
        />
        <Reopenings reopenings={query.data.reopenings} />
        <DecidedAfterClose changes={query.data.decidedAfterClose} />
      </>
    );
  }

  return (
    <section
      aria-label="Situação do mês"
      className="flex flex-col gap-3 rounded-lg border border-border p-3"
    >
      {body}
      {dialog?.kind === 'reopen' && (
        <ReopenDialog month={dialog.month} onClose={() => setDialog(null)} {...handlers} />
      )}
      {dialog?.kind === 'close' && (
        <CloseDialog month={dialog.month} onClose={() => setDialog(null)} {...handlers} />
      )}
    </section>
  );
}

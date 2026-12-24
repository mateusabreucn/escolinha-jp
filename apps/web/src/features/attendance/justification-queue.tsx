import {
  getApiAttendanceJustificationsOptions,
  getApiAttendanceJustificationsQueryKey,
  type AttendanceJustification,
  type AttendanceJustificationList,
} from '@escolinha/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Check, ClipboardCheck, X } from 'lucide-react';
import { DataList, RowAction, RowLink, type DataColumn } from '@/components/ui/data-list';
import { EmptyState } from '@/components/ui/empty-state';
import { toast } from '@/components/ui/sonner';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import {
  DecisionDialog,
  decisionLabels,
  type Decision,
  type DecisionOutcome,
} from './decision-dialog';
import { isDenied } from './denied';
import {
  QUEUE_DENIED,
  QUEUE_EMPTY,
  QUEUE_ERROR,
  notDecided,
  periodLabel,
} from './justification-labels';
import { JustificationBody } from './justification-parts';
import { PENDING_QUEUE_QUERY } from './query-keys';
import { useInvalidateAttendance } from './use-invalidate-attendance';

const queueColumns: DataColumn<AttendanceJustification>[] = [
  {
    key: 'athlete',
    label: 'Atleta',
    width: '1.2fr',
    title: (justification) => justification.athlete.fullName,
    render: ({ athlete }) => (
      <RowLink
        to={`/atletas/${athlete.id}?aba=frequencia`}
        className="min-w-0 break-words font-medium underline cut-cells:truncate"
      >
        {athlete.fullName}
      </RowLink>
    ),
  },
  {
    key: 'period',
    label: 'Período',
    width: '1fr',
    slot: 'subtitle',
    render: (justification) => periodLabel(justification),
  },
  {
    key: 'reason',
    label: 'Justificativa',
    width: '2.2fr',
    render: (justification) => (
      <span className="flex min-w-0 flex-col gap-1">
        <JustificationBody justification={justification} />
      </span>
    ),
  },
];

/**
 * The decider's queue (M6-D14, D19): the pending justifications the viewer may decide, oldest
 * first, with "Aceitar" and "Recusar". The "Justificativas" tab of `/frequencia` mounts it (M6-10).
 */
export function JustificationQueue() {
  const query = useQuery({
    ...getApiAttendanceJustificationsOptions(PENDING_QUEUE_QUERY),
    retry: false,
  });
  const [deciding, setDeciding] = useState<{
    justification: AttendanceJustification;
    decision: Decision;
  } | null>(null);
  const queryClient = useQueryClient();
  const invalidate = useInvalidateAttendance();

  function settle(id: string, result: DecisionOutcome) {
    if (result.ok) {
      // It leaves at once, without waiting for the queue to be read again.
      queryClient.setQueryData<AttendanceJustificationList>(
        getApiAttendanceJustificationsQueryKey(PENDING_QUEUE_QUERY),
        (list) => list && { justifications: list.justifications.filter((one) => one.id !== id) },
      );
    }
    // Only a dialog of that justification closes: another one may have been opened meanwhile.
    setDeciding((open) => (open?.justification.id === id ? null : open));
    if (result.ok) toast.success(result.message);
    else toast.error(result.message);
    void invalidate();
  }

  let body: ReactNode;
  if (query.isError && isDenied(query.error)) {
    body = <p role="alert">{QUEUE_DENIED}</p>;
  } else if (query.data === undefined) {
    body = query.isError ? (
      <RetryNote message={QUEUE_ERROR} onRetry={() => void query.refetch()} />
    ) : (
      <LoadingNote />
    );
  } else if (query.data.justifications.length === 0) {
    body = <EmptyState icon={ClipboardCheck} title={QUEUE_EMPTY} />;
  } else {
    body = (
      <DataList
        label="Justificativas pendentes"
        columns={queueColumns}
        items={query.data.justifications}
        getKey={(justification) => justification.id}
        getLabel={(justification) => justification.athlete.fullName}
        actions={(justification) =>
          justification.canDecide &&
          (['accepted', 'refused'] as const).map((decision) => (
            <RowAction
              key={decision}
              label={decisionLabels[decision].action}
              ariaLabel={`${decisionLabels[decision].action} a justificativa de ${justification.athlete.fullName}, ${periodLabel(justification)}`}
              icon={decision === 'accepted' ? Check : X}
              variant={decision === 'accepted' ? 'primary' : 'secondary'}
              onClick={() => setDeciding({ justification, decision })}
            />
          ))
        }
        actionsWidth="6rem"
      />
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-3">
      {body}
      {deciding && (
        <DecisionDialog
          {...deciding}
          onClose={() => setDeciding(null)}
          onSettled={settle}
          onUnseenFailure={(justification) =>
            toast.error(notDecided(periodLabel(justification), justification.athlete.fullName))
          }
        />
      )}
    </div>
  );
}

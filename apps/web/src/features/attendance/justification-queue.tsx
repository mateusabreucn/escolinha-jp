import {
  getApiAttendanceJustificationsOptions,
  getApiAttendanceJustificationsQueryKey,
  type AttendanceJustification,
  type AttendanceJustificationList,
} from '@escolinha/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { FormError, LoadingNote, RetryNote, StatusNote } from '@/features/groups/ui-parts';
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

function QueueItem({
  justification,
  onDecide,
}: {
  justification: AttendanceJustification;
  onDecide: (decision: Decision) => void;
}) {
  const { athlete } = justification;
  const period = periodLabel(justification);
  return (
    <li
      aria-label={athlete.fullName}
      className="flex flex-col gap-2 rounded-lg border border-border p-3"
    >
      <Link
        to={`/atletas/${athlete.id}?aba=frequencia`}
        className="flex min-h-11 items-center self-start text-base font-semibold text-primary underline wrap-anywhere focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {athlete.fullName}
      </Link>
      <p className="font-medium">{period}</p>
      <JustificationBody justification={justification} />
      {justification.canDecide && (
        <div className="grid grid-cols-2 gap-2 sm:flex">
          {(['accepted', 'refused'] as const).map((decision) => (
            <Button
              key={decision}
              type="button"
              variant={decision === 'accepted' ? 'primary' : 'secondary'}
              aria-label={`${decisionLabels[decision].action} a justificativa de ${athlete.fullName}, ${period}`}
              onClick={() => onDecide(decision)}
            >
              {decisionLabels[decision].action}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}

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
  const [outcome, setOutcome] = useState<DecisionOutcome | null>(null);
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
    setOutcome(result);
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
    body = <p>{QUEUE_EMPTY}</p>;
  } else {
    body = (
      <ul aria-label="Justificativas pendentes" className="flex flex-col gap-3">
        {query.data.justifications.map((justification) => (
          <QueueItem
            key={justification.id}
            justification={justification}
            onDecide={(decision) => {
              setOutcome(null);
              setDeciding({ justification, decision });
            }}
          />
        ))}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {outcome &&
        (outcome.ok ? (
          <StatusNote>{outcome.message}</StatusNote>
        ) : (
          <FormError>{outcome.message}</FormError>
        ))}
      {body}
      {deciding && (
        <DecisionDialog
          {...deciding}
          onClose={() => setDeciding(null)}
          onSettled={settle}
          onUnseenFailure={(justification) =>
            setOutcome({
              ok: false,
              message: notDecided(periodLabel(justification), justification.athlete.fullName),
            })
          }
        />
      )}
    </div>
  );
}

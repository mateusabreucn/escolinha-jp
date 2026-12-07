import {
  getApiAssignmentsByIdAttendanceOptions,
  type AssignmentDetail,
} from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { LoadingNote } from '@/features/groups/ui-parts';
import { RollCallEntry } from './roll-call-entry';

/**
 * "Chamada" on `/atribuicoes/:id` (M6 spec §4.2). Shown when the API says the viewer manages the
 * training (`canUpdate`): opening, marking and editing follow the same rule (M6-D3), and the panel
 * cannot work it out itself for a coach of the athlete (`/auth/me` has no coached list). The
 * state comes from `GET …/attendance`: 404 `attendance_not_open` means not opened yet.
 */
export function RollCallSection({ assignment }: { assignment: AssignmentDetail }) {
  const id = useId();
  const query = useQuery({
    ...getApiAssignmentsByIdAttendanceOptions({ path: { id: assignment.id } }),
    retry: false,
  });

  let progress: { marked: number; expected: number } | null | undefined;
  if (query.data) {
    const { records } = query.data;
    progress = {
      // An accepted justification counts, as on the roll call screen (M6-D15).
      marked: records.filter((record) => record.effectiveStatus !== null).length,
      expected: records.length,
    };
  } else if (query.isPending) {
    progress = undefined;
  } else {
    // 404 `attendance_not_open`, or the state could not be read: the roll call screen itself
    // opens or reads it, so "Fazer chamada" is offered either way.
    progress = null;
  }

  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-2 rounded-lg border border-border p-4"
    >
      <h2 id={id} className="text-lg font-semibold">
        Chamada
      </h2>
      {progress === undefined ? (
        <LoadingNote />
      ) : (
        <RollCallEntry
          assignmentId={assignment.id}
          date={assignment.date}
          progress={progress}
          explainNotYet
        />
      )}
    </section>
  );
}

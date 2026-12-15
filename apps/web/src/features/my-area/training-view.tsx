import { postApiAssignmentsByIdSeenMutation, type AthleteWeek } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { AnswerDetails } from '@/features/trainings/answer-details';
import { locationName, longDay, timeRange } from '@/features/trainings/assignment-labels';
import { BlocksView } from '@/features/trainings/blocks-view';
import { CommentThread } from '@/features/trainings/comment-thread';
import { PdfPanel } from '@/features/trainings/pdf-panel';
import { recordedItems } from '@/features/trainings/recorded-items';
import { useRefreshNews } from '@/features/trainings/use-refresh-feedback';
import { todayInBrazil } from '@/lib/format-day';
import { AnswerForm } from './answer-form';
import { groupName } from './training-labels';

export type WeekTraining = AthleteWeek['assignments'][number];

/** Tells the API the training was opened (M5-D22). A failure only leaves it marked as new. */
function useMarkSeen(assignment: WeekTraining, athleteId: string) {
  const refresh = useRefreshNews();
  const { mutate } = useMutation({
    ...postApiAssignmentsByIdSeenMutation(),
    onSuccess: () => void refresh(),
  });
  const asked = useRef(false);
  const { id, seen } = assignment;
  useEffect(() => {
    if (seen || asked.current) return;
    asked.current = true;
    mutate({ path: { id }, query: { athleteId } });
  }, [id, seen, athleteId, mutate]);
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="min-w-0 break-words font-medium">{children}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h3 id={headingId} className="text-lg font-semibold">
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * The form for the family from the training's date on; before it, a note. Whoever else the API
 * lets see this week reads the answer. The API decides on every send.
 */
function Answer({ athleteId, assignment }: { athleteId: string; assignment: WeekTraining }) {
  const { actor } = useCurrentActor();
  const family =
    actor !== null &&
    (actor.derived.athleteIds.includes(athleteId) ||
      actor.derived.guardianOfAthleteIds.includes(athleteId));
  const { training, feedback } = assignment;

  if (!family) {
    return feedback ? (
      <AnswerDetails feedback={feedback} blocks={training.blocks} />
    ) : (
      <p className="text-sm text-muted-foreground">Sem resposta.</p>
    );
  }
  if (todayInBrazil() < assignment.date) {
    return <p className="text-sm">A resposta abre no dia do treino, {longDay(assignment.date)}.</p>;
  }
  return (
    <AnswerForm
      assignmentId={assignment.id}
      athleteId={athleteId}
      feedback={feedback}
      items={recordedItems(training.blocks)}
    />
  );
}

/** One training of the week: what to do, the answer and the conversation under it. */
export function TrainingView({
  athleteId,
  assignment,
}: {
  athleteId: string;
  assignment: WeekTraining;
}) {
  useMarkSeen(assignment, athleteId);
  const { training } = assignment;
  return (
    <article className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <h2 className="wrap-anywhere text-xl font-semibold">{training.title}</h2>
        <dl className="grid grid-cols-2 gap-3 rounded-lg border border-border p-4 text-sm">
          <Fact term="Data">{longDay(assignment.date)}</Fact>
          <Fact term="Horário">{timeRange(assignment)}</Fact>
          <Fact term="Local">{locationName(assignment)}</Fact>
          <Fact term="Grupo">{groupName(assignment)}</Fact>
        </dl>
        {training.goal && (
          <p className="whitespace-pre-line wrap-anywhere text-sm">{training.goal}</p>
        )}
        {training.notes && (
          <p className="whitespace-pre-line wrap-anywhere text-sm text-muted-foreground">
            {training.notes}
          </p>
        )}
      </div>
      <Section title="Conteúdo">
        {training.mode === 'pdf' ? (
          <PdfPanel trainingId={training.id} pdf={training.pdf} canUpload={false} />
        ) : (
          <BlocksView blocks={training.blocks} />
        )}
      </Section>
      <Section title="Resposta">
        <Answer athleteId={athleteId} assignment={assignment} />
      </Section>
      <Section title="Comentários">
        {assignment.feedback ? (
          <CommentThread assignmentId={assignment.id} athleteId={athleteId} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Os comentários abrem depois que a resposta for enviada.
          </p>
        )}
      </Section>
    </article>
  );
}

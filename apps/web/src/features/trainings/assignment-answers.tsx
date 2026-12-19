import {
  getApiAssignmentsByIdFeedbackOptions,
  getApiTrainingsByIdOptions,
  type AssignmentDetail,
  type AssignmentFeedbackList,
  type Training,
} from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { MessageSquare } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { newCommentsLabel } from '@/components/news-badge';
import { Button } from '@/components/ui/button';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { AnswerDetails } from './answer-details';
import { CommentThread } from './comment-thread';

const LOAD_ERROR = 'Não foi possível carregar as respostas.';

/** One athlete's answer. The thread opens on request, so the unread mark shows whose is new. */
function AnswerCard({
  assignmentId,
  answer,
  blocks,
}: {
  assignmentId: string;
  answer: AssignmentFeedbackList[number];
  blocks: Training['blocks'];
}) {
  const nameId = useId();
  const threadId = useId();
  const [open, setOpen] = useState(false);
  return (
    <li
      aria-labelledby={nameId}
      className="flex flex-col gap-3 rounded-lg border border-border p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={nameId} className="min-w-0 wrap-anywhere text-base font-semibold">
          {answer.fullName}
        </h3>
        <Badge>{answer.feedback.completed ? 'Feito' : 'Não feito'}</Badge>
        {answer.unreadComments > 0 && (
          <Badge tone="accent">{newCommentsLabel(answer.unreadComments)}</Badge>
        )}
      </div>
      <AnswerDetails feedback={answer.feedback} blocks={blocks} />
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        aria-expanded={open}
        aria-controls={open ? threadId : undefined}
        aria-describedby={nameId}
        onClick={() => setOpen((value) => !value)}
      >
        <MessageSquare aria-hidden className="size-4" />
        Comentários
      </Button>
      {open && (
        <div id={threadId}>
          <CommentThread assignmentId={assignmentId} athleteId={answer.athleteId} />
        </div>
      )}
    </li>
  );
}

/** Every answer to a scheduled training, for its managers (M5-D14). */
export function AssignmentAnswers({ assignment }: { assignment: AssignmentDetail }) {
  const headingId = useId();
  const answers = useQuery({
    ...getApiAssignmentsByIdFeedbackOptions({ path: { id: assignment.id } }),
    retry: false,
    refetchOnMount: 'always',
  });
  // The marks need the exercise names and what each one measures.
  const training = useQuery({
    ...getApiTrainingsByIdOptions({ path: { id: assignment.training.id } }),
    enabled: (answers.data?.length ?? 0) > 0,
    retry: false,
  });

  function retry() {
    if (answers.data === undefined) void answers.refetch();
    else void training.refetch();
  }

  let body: ReactNode;
  if (answers.data?.length === 0) {
    body = <p className="text-sm text-muted-foreground">Ninguém respondeu ainda.</p>;
  } else if (answers.data !== undefined && training.data !== undefined) {
    const { blocks } = training.data;
    body = (
      <ul aria-labelledby={headingId} className="flex flex-col gap-2">
        {answers.data.map((answer) => (
          <AnswerCard
            key={answer.athleteId}
            assignmentId={assignment.id}
            answer={answer}
            blocks={blocks}
          />
        ))}
      </ul>
    );
  } else if (answers.isError || training.isError) {
    body = <RetryNote message={LOAD_ERROR} onRetry={retry} />;
  } else {
    body = <LoadingNote />;
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-lg font-semibold">
        Respostas
      </h2>
      {body}
    </section>
  );
}

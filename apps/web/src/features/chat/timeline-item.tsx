import type { ChatAssignmentReference, ChatItem } from '@escolinha/api-client';
import { ChevronRight, ClipboardCheck, Dumbbell, Reply, Trash2 } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { dayHeading, weekOfDay } from '@/features/trainings/assignment-labels';
import { cn } from '@/lib/utils';
import { answerLabel, DELETED_MESSAGE, timeOf } from './chat-text';
import type { PendingItem } from './use-outbox';

/** How a training is opened from here: whose week it is in, and what the link does on a phone. */
export interface TrainingLink {
  athleteId: string;
  /** The athlete and their guardians read it in "Agenda"; staff and coaches in the assignment. */
  family: boolean;
  /** On a phone the page takes the place of the open chat in the history. */
  replace: boolean;
}

function trainingHref({ athleteId, family }: TrainingLink, { id, date }: ChatAssignmentReference) {
  if (!family) return `/atribuicoes/${id}`;
  const query = new URLSearchParams({ aba: 'agenda', week: weekOfDay(date), treino: id });
  return `/minha-area/${athleteId}?${query.toString()}`;
}

/** A training, or the answer to one: a card across the conversation, so it never reads as a message. */
function TrainingCard({
  link,
  assignment,
  at,
  label,
  icon,
  children,
}: {
  link: TrainingLink;
  assignment: ChatAssignmentReference;
  at: string;
  label: string;
  icon: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col rounded-lg border border-border bg-background">
      <Link
        to={trainingHref(link, assignment)}
        replace={link.replace}
        className="flex min-h-11 items-center gap-3 rounded-lg p-3 hover:bg-muted focus-visible:-outline-offset-2 [&_svg]:size-4 [&_svg]:shrink-0"
      >
        {icon}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-xs text-muted-foreground">
            {label} · {timeOf(at)}
          </span>{' '}
          <span className="font-medium [overflow-wrap:anywhere]">{assignment.title}</span>{' '}
          <span className="text-sm text-muted-foreground">{dayHeading(assignment.date)}</span>
        </span>
        <ChevronRight aria-hidden className="text-muted-foreground" />
      </Link>
      {children}
    </div>
  );
}

function Bubble({ mine, muted, children }: { mine: boolean; muted: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        // Plain text on purpose: React escapes it, and an address in it stays text.
        'w-fit max-w-full rounded-lg px-3 py-2 text-base whitespace-pre-wrap [overflow-wrap:anywhere] md:text-sm',
        muted
          ? 'border border-dashed border-border text-muted-foreground italic'
          : mine
            ? 'bg-primary text-primary-foreground'
            : 'bg-muted text-foreground',
      )}
    >
      {children}
    </div>
  );
}

function Written({
  item,
  link,
  mine,
  showAuthor,
  onDelete,
}: {
  item: Extract<ChatItem, { type: 'message' | 'training_comment' }>;
  link: TrainingLink;
  mine: boolean;
  showAuthor: boolean;
  onDelete: (messageId: string) => void;
}) {
  const time = timeOf(item.at);
  return (
    <div
      className={cn('group/message flex flex-col', mine ? 'items-end pl-8' : 'items-start pr-8')}
    >
      <span
        className={cn(
          'max-w-full text-xs font-medium [overflow-wrap:anywhere]',
          mine || !showAuthor ? 'sr-only' : 'pb-1',
        )}
      >
        {mine ? 'Você' : item.author.name}
      </span>{' '}
      {item.type === 'training_comment' && (
        <Link
          to={trainingHref(link, item.assignment)}
          replace={link.replace}
          className="flex min-h-11 max-w-full items-center gap-1.5 rounded-md text-sm text-primary hover:underline md:min-h-0 md:pb-1 md:text-xs"
        >
          <Dumbbell aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">Comentário em {item.assignment.title}</span>
        </Link>
      )}{' '}
      <div className={cn('flex max-w-full items-center', mine && 'flex-row-reverse')}>
        <Bubble mine={mine} muted={item.body === null}>
          {item.body ?? DELETED_MESSAGE}
        </Bubble>
        {item.type === 'message' && item.canDelete && (
          <Tooltip label="Excluir mensagem">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Excluir mensagem das ${time}`}
              onClick={() => onDelete(item.id)}
              // Quiet with a mouse until it is wanted; a finger has no hover, so it always shows.
              className="min-w-11 px-0 text-muted-foreground md:min-w-control-sm pointer-fine:opacity-0 pointer-fine:group-hover/message:opacity-100 pointer-fine:focus-visible:opacity-100"
            >
              <Trash2 aria-hidden />
            </Button>
          </Tooltip>
        )}
      </div>{' '}
      <span className="pt-1 text-xs text-muted-foreground">
        <time dateTime={item.at}>{time}</time>
        {item.type === 'training_comment' && item.editedAt && item.body !== null && ' · editado'}
      </span>
    </div>
  );
}

/** One item of the conversation. The conversation puts it in its list. */
export const TimelineItem = memo(function TimelineItem({
  item,
  link,
  mine,
  showAuthor,
  onReply,
  onDelete,
}: {
  item: ChatItem;
  link: TrainingLink;
  mine: boolean;
  showAuthor: boolean;
  onReply: (assignment: ChatAssignmentReference) => void;
  onDelete: (messageId: string) => void;
}) {
  if (item.type === 'training_assigned') {
    return (
      <TrainingCard
        link={link}
        assignment={item.assignment}
        at={item.at}
        label="Treino agendado"
        icon={<Dumbbell aria-hidden />}
      />
    );
  }
  if (item.type === 'answer_sent') {
    return (
      <TrainingCard
        link={link}
        assignment={item.assignment}
        at={item.at}
        label={`Resposta: ${answerLabel(item)}`}
        icon={<ClipboardCheck aria-hidden />}
      >
        {item.canComment && (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="self-start px-3"
            aria-label={`Responder sobre ${item.assignment.title}`}
            onClick={() => onReply(item.assignment)}
          >
            <Reply aria-hidden />
            Responder
          </Button>
        )}
      </TrainingCard>
    );
  }
  return (
    <Written item={item} link={link} mine={mine} showAuthor={showAuthor} onDelete={onDelete} />
  );
});

/** A text written here and not confirmed yet. It keeps its place at the end until it is. */
export function PendingMessage({
  pending,
  onRetry,
  onDiscard,
}: {
  pending: PendingItem;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  const failed = pending.status === 'failed';
  return (
    <div className="flex flex-col items-end pl-8">
      <span className="sr-only">Você</span>{' '}
      {pending.training && (
        <span className="flex max-w-full items-center gap-1.5 pb-1 text-xs text-muted-foreground">
          <Dumbbell aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">Comentário em {pending.training.title}</span>
        </span>
      )}
      <Bubble mine muted={false}>
        {pending.body}
      </Bubble>
      {pending.status === 'sending' && (
        <span className="pt-1 text-xs text-muted-foreground">Enviando…</span>
      )}
      {failed && (
        <>
          <p role="alert" className="pt-1 text-right text-sm font-medium text-danger">
            {pending.error}
          </p>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" size="sm" onClick={onDiscard}>
              Descartar
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
              Tentar de novo
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

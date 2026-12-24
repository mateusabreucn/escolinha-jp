import type { ChatAssignmentReference, ChatItem } from '@escolinha/api-client';
import { ArrowDown, MessagesSquare } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { todayInBrazil } from '@/lib/format-day';
import { announcementOf, dayOf, daySeparator, NOTHING_YET, READ_ONLY } from './chat-text';
import { Composer, type Draft } from './composer';
import { DeleteMessageDialog } from './delete-message-dialog';
import { arrivals, authorOf, isFromSomeoneElse, itemKey } from './timeline';
import { PendingMessage, TimelineItem, type TrainingLink } from './timeline-item';
import { useMarkRead } from './use-mark-read';
import { stillPending, type PendingItem, type useOutbox } from './use-outbox';
import { useReadingPosition } from './use-reading-position';
import { useTimeline } from './use-timeline';

const NO_ITEMS: ChatItem[] = [];
const NO_PENDING: PendingItem[] = [];

/** The items that came in while the conversation is open, for the ear and for the "new" button. */
function useArrivals(items: ChatItem[] | undefined) {
  const seen = useRef(items);
  const [latest, setLatest] = useState<ChatItem[]>([]);
  useEffect(() => {
    const before = seen.current;
    seen.current = items;
    if (!before || !items) return;
    const news = arrivals(before, items);
    if (news.length > 0) setLatest(news);
  }, [items]);
  return latest;
}

export function Conversation({
  athleteId,
  userId,
  family,
  wide,
  draft,
  onDraft,
  outbox,
}: {
  athleteId: string;
  userId: string;
  /** Whether the reader is the athlete or a guardian, who open a training in their own area. */
  family: boolean;
  wide: boolean;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  outbox: ReturnType<typeof useOutbox>;
}) {
  const timeline = useTimeline(athleteId);
  const { data, older, loadOlder } = timeline;
  const loaded = data?.items;
  const items = loaded ?? NO_ITEMS;
  const mine = outbox.outboxes[athleteId] ?? NO_PENDING;
  const pending = useMemo(() => stillPending(mine, items, userId), [mine, items, userId]);
  const { settle } = outbox;
  useEffect(() => {
    if (loaded) settle(athleteId, loaded);
  }, [settle, athleteId, loaded, mine]);

  const version = useMemo(() => ({ items, pending, older }), [items, pending, older]);
  const { area, attach, atEnd, onScroll, goToEnd } = useReadingPosition(version, () => {
    // After an error the button is there; scrolling does not insist.
    if (older === 'idle') void loadOlder();
  });
  useMarkRead({
    athleteId,
    userId,
    items: loaded,
    reading: atEnd,
    updatedAt: timeline.dataUpdatedAt,
  });

  const news = useArrivals(loaded);
  const announcement = useMemo(
    () => announcementOf(news.filter((item) => isFromSomeoneElse(item, userId))),
    [news, userId],
  );
  const [unseen, setUnseen] = useState(false);
  useEffect(() => {
    if (news.some((item) => authorOf(item)?.userId !== userId)) setUnseen(true);
  }, [news, userId]);
  useEffect(() => {
    if (atEnd) setUnseen(false);
  }, [atEnd, news]);

  const [deleting, setDeleting] = useState<string | null>(null);
  const wasDeleting = useRef(false);
  useEffect(() => {
    // The button that opened the dialog went away with the message: the focus stays in the chat.
    if (wasDeleting.current && deleting === null && document.activeElement === document.body) {
      area.current?.focus({ preventScroll: true });
    }
    wasDeleting.current = deleting !== null;
  }, [deleting, area]);
  const link = useMemo<TrainingLink>(
    () => ({ athleteId, family, replace: !wide }),
    [athleteId, family, wide],
  );
  const text = draft.text;
  const reply = useCallback(
    (training: ChatAssignmentReference) => onDraft({ text, training }),
    [onDraft, text],
  );

  if (timeline.gone) {
    return (
      <EmptyState
        icon={MessagesSquare}
        title="Esta conversa não está mais disponível."
        description="Você não acompanha mais este(a) atleta."
      />
    );
  }
  if (!data) {
    return (
      <div className="p-4">
        {timeline.failed ? (
          <RetryNote message="Não foi possível carregar a conversa." onRetry={timeline.retry} />
        ) : (
          <LoadingNote />
        )}
      </div>
    );
  }

  const today = todayInBrazil();
  return (
    <>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={attach}
          data-slot="chat-timeline"
          role="region"
          aria-label="Mensagens"
          // Focusable, so the keyboard can scroll it.
          tabIndex={0}
          onScroll={onScroll}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain [overflow-anchor:none] focus-visible:-outline-offset-2"
        >
          <div className="flex grow flex-col gap-3 p-3">
            {data.olderCursor !== null && (
              <div className="flex flex-col items-center gap-1">
                {older === 'error' && (
                  <p role="alert" className="text-sm text-danger">
                    Não foi possível carregar as mensagens anteriores.
                  </p>
                )}
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  loading={older === 'loading'}
                  onClick={() => void loadOlder()}
                >
                  Carregar mensagens anteriores
                </Button>
              </div>
            )}
            {items.length === 0 && pending.length === 0 && (
              <EmptyState
                icon={MessagesSquare}
                title={NOTHING_YET}
                description={
                  data.canPost ? 'Escreva a primeira. Os treinos também aparecem aqui.' : undefined
                }
              />
            )}
            {(items.length > 0 || pending.length > 0) && (
              // `mt-auto`: a short conversation sits at the bottom, next to the field.
              <ol aria-label="Conversa" className="mt-auto flex flex-col gap-3">
                {items.map((item, index) => {
                  const previous = items[index - 1];
                  const day = dayOf(item.at);
                  const newDay = !previous || dayOf(previous.at) !== day;
                  const author = authorOf(item);
                  return (
                    <li key={itemKey(item)} data-item={itemKey(item)} className="flex flex-col">
                      {newDay && <DaySeparator label={daySeparator(day, today)} />}
                      <TimelineItem
                        item={item}
                        link={link}
                        mine={author?.userId === userId}
                        showAuthor={
                          newDay || (previous && authorOf(previous)?.userId) !== author?.userId
                        }
                        onReply={reply}
                        onDelete={setDeleting}
                      />
                    </li>
                  );
                })}
                {pending.map((item) => (
                  <li key={item.clientId}>
                    <PendingMessage
                      pending={item}
                      onRetry={() => outbox.retry(athleteId, item)}
                      onDiscard={() => outbox.discard(athleteId, item.clientId)}
                    />
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
        {unseen && !atEnd && (
          <Button
            type="button"
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-md"
            onClick={() => {
              goToEnd();
              // The button goes away: the keyboard goes on from the messages.
              area.current?.focus({ preventScroll: true });
            }}
          >
            <ArrowDown aria-hidden />
            Novas mensagens
          </Button>
        )}
      </div>
      <p role="status" aria-label="Novidades da conversa" className="sr-only">
        {announcement}
      </p>
      {timeline.failed && (
        <p className="shrink-0 px-3 py-1 text-sm text-muted-foreground">
          Não foi possível atualizar. Tentando de novo…
        </p>
      )}
      {data.canPost || draft.training ? (
        <Composer
          draft={draft}
          wide={wide}
          onChange={onDraft}
          onSend={({ text: body, training }) => {
            outbox.send(athleteId, { body, training, since: items.at(-1)?.at ?? '' });
            onDraft({ text: '', training: null });
            goToEnd();
          }}
        />
      ) : (
        <p className="shrink-0 border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-sm text-muted-foreground">
          {READ_ONLY}
        </p>
      )}
      {deleting !== null && (
        <DeleteMessageDialog
          athleteId={athleteId}
          messageId={deleting}
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
}

function DaySeparator({ label }: { label: string }) {
  return (
    <div
      role="separator"
      aria-label={label}
      className="flex items-center gap-3 pt-1 pb-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border"
    >
      <span aria-hidden className="first-letter:uppercase">
        {label}
      </span>
    </div>
  );
}

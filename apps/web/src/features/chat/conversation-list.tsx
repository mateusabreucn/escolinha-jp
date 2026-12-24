import {
  getApiChatConversationsInfiniteOptions,
  type ChatConversationList,
} from '@escolinha/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { MessagesSquare, SearchX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NewsBadge } from '@/components/news-badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { useDebounced } from '@/features/trainings/use-debounced';
import { todayInBrazil } from '@/lib/format-day';
import { useIsWide } from '@/lib/use-is-wide';
import { cn } from '@/lib/utils';
import type { ChatAthlete } from './chat-entry';
import { NOTHING_YET, previewOf, shortWhen, unreadLabel } from './chat-text';

const LIST_POLL_MS = 30_000;
const SEARCH_DELAY_MS = 300;
const SEARCH_MAX_LENGTH = 100;

type Conversation = ChatConversationList['items'][number];

function ConversationRow({
  conversation: { athlete, lastItem, unreadCount },
  userId,
  today,
  onSelect,
}: {
  conversation: Conversation;
  userId: string;
  today: string;
  onSelect: (athlete: ChatAthlete) => void;
}) {
  const unread = unreadCount > 0;
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(athlete)}
        className="flex w-full flex-col gap-0.5 rounded-md px-3 py-2.5 text-left hover:bg-muted focus-visible:-outline-offset-2"
      >
        <span className="flex w-full items-baseline gap-2">
          <span
            className={cn(
              'min-w-0 flex-1 truncate text-base md:text-sm',
              unread ? 'font-semibold' : 'font-medium',
            )}
          >
            {athlete.fullName}
          </span>{' '}
          {lastItem && (
            <time dateTime={lastItem.at} className="shrink-0 text-xs text-muted-foreground">
              {shortWhen(lastItem.at, today)}
            </time>
          )}
        </span>{' '}
        <span className="flex w-full items-center gap-2">
          <span
            className={cn(
              'min-w-0 flex-1 truncate text-sm',
              unread ? 'text-foreground' : 'text-muted-foreground',
            )}
          >
            {lastItem ? previewOf(lastItem, userId) : NOTHING_YET}
          </span>
          <NewsBadge count={unreadCount} label={unreadLabel(unreadCount)} />
        </span>
      </button>
    </li>
  );
}

/** Every conversation the person may read, the most recent first, and athletes with none yet last. */
export function ConversationList({
  userId,
  search: searchable,
  onSelect,
}: {
  userId: string;
  search: boolean;
  onSelect: (athlete: ChatAthlete) => void;
}) {
  const [typed, setTyped] = useState('');
  const search = useDebounced(typed.trim(), SEARCH_DELAY_MS);
  const wide = useIsWide('48rem');
  const field = useRef<HTMLInputElement>(null);
  // On a phone the keyboard would cover the list nobody has seen yet.
  useEffect(() => {
    if (wide) field.current?.focus();
  }, [wide]);

  const list = useInfiniteQuery({
    ...getApiChatConversationsInfiniteOptions({ query: search ? { search } : {} }),
    initialPageParam: {},
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: (before) => before,
    refetchInterval: ({ state }) => (state.data === undefined ? false : LIST_POLL_MS),
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    retry: false,
  });

  // Pages move while they are read one after the other: an athlete may come in two of them.
  const conversations = [
    ...new Map(
      list.data?.pages.flatMap((page) => page.items).map((item) => [item.athlete.id, item]),
    ).values(),
  ];
  const today = todayInBrazil();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {searchable && (
        <div className="shrink-0 border-b border-border p-3">
          <Input
            ref={field}
            type="search"
            aria-label="Buscar atleta"
            placeholder="Buscar atleta"
            autoComplete="off"
            maxLength={SEARCH_MAX_LENGTH}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onClear={() => setTyped('')}
          />
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-2">
        {list.isPending && (
          <div className="p-2">
            <LoadingNote />
          </div>
        )}
        {list.data === undefined && list.isError && (
          <div className="p-2">
            <RetryNote
              message="Não foi possível carregar as conversas."
              onRetry={() => void list.refetch()}
            />
          </div>
        )}
        {list.data && conversations.length === 0 && (
          <EmptyState
            icon={search ? SearchX : MessagesSquare}
            title={search ? 'Nenhum atleta com esse nome.' : 'Nenhuma conversa ainda.'}
            description={
              search
                ? 'Confira o nome, com os acentos.'
                : 'As conversas dos atletas que você acompanha aparecem aqui.'
            }
          />
        )}
        {conversations.length > 0 && (
          <ul aria-label="Conversas" className="flex flex-col">
            {conversations.map((conversation) => (
              <ConversationRow
                key={conversation.athlete.id}
                conversation={conversation}
                userId={userId}
                today={today}
                onSelect={onSelect}
              />
            ))}
          </ul>
        )}
        {list.isFetchNextPageError && (
          <p role="alert" className="px-3 pt-2 text-sm text-danger">
            Não foi possível carregar mais conversas.
          </p>
        )}
        {list.hasNextPage && (
          <Button
            variant="secondary"
            className="m-2 shrink-0"
            loading={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            Carregar mais
          </Button>
        )}
      </div>
    </div>
  );
}

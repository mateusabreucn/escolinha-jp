import {
  getApiChatConversationsInfiniteQueryKey,
  getApiChatUnreadCountOptions,
} from '@escolinha/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle, X } from 'lucide-react';
import { Suspense, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { NewsBadge } from '@/components/news-badge';
import { Tooltip } from '@/components/ui/tooltip';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote } from '@/features/groups/ui-parts';
import { useIsWide } from '@/lib/use-is-wide';
import { cn } from '@/lib/utils';
import { chatEntryOf, type ChatAthlete, type ChatEntry } from './chat-entry';
import { ChatPanel } from './chat-panel';
import { AUDIENCE, CHAT_TITLE, unreadLabel } from './chat-text';
import { NO_DRAFT, type Draft } from './composer';
import { ConversationList } from './conversation-list';
import { Conversation, loadConversation } from './lazy-conversation';
import { useChatOpen } from './use-chat-open';
import { useOutbox } from './use-outbox';
import { usePresence } from './use-presence';

/** How often the count is asked for while the chat is closed. */
export const UNREAD_POLL_MS = 45_000;
/** The panel's own exit, shorter than its entrance is noticed. */
const EXIT_MS = 150;

const ROLL_CALL = /^\/chamada(\/|$)/;

/** Tells `index.css` what sits in the corner, so toasts and the end of each page stay clear of it. */
function useCornerFlags(button: boolean, open: boolean) {
  useEffect(() => {
    const { dataset } = document.documentElement;
    if (button) dataset.chatButton = '';
    if (button && open) dataset.chatOpen = '';
    return () => {
      delete dataset.chatButton;
      delete dataset.chatOpen;
    };
  }, [button, open]);
}

/** Drops every conversation from memory when the session of this person ends. */
function useForgetOnLeave() {
  const queryClient = useQueryClient();
  useEffect(
    () => () =>
      queryClient.removeQueries({
        predicate: ({ queryKey: [first] }) => {
          if (first === 'chatTimeline') return true;
          const id = typeof first === 'object' && first !== null && '_id' in first && first._id;
          return id === getApiChatConversationsInfiniteQueryKey()[0]._id;
        },
      }),
    [queryClient],
  );
}

/**
 * The floating chat: one button in the corner of every signed-in screen, with what is unread, and
 * the window it opens. Mounted once in the shell, outside the page, so it stays open and keeps what
 * is being written while the pages change. Everything it holds is in memory: `key` ends it with the
 * session it belongs to.
 */
export function ChatDock() {
  const { user, offline } = useCurrentActor();
  const entry = user && !offline ? chatEntryOf(user) : null;
  if (!user || !entry) return null;
  const family = [...user.derived.athleteIds, ...user.derived.guardianOfAthleteIds];
  return <Dock key={user.id} userId={user.id} entry={entry} family={family} />;
}

function Dock({ userId, entry, family }: { userId: string; entry: ChatEntry; family: string[] }) {
  const { pathname } = useLocation();
  // The roll call has its own actions at the end of the screen, and works without a network.
  const hidden = ROLL_CALL.test(pathname);
  const wide = useIsWide('48rem');
  const { open, show, hide } = useChatOpen(wide);
  const visible = open && !hidden;
  const mounted = usePresence(visible, wide ? EXIT_MS : 0) && !hidden && (visible || wide);

  const [chosen, setChosen] = useState<ChatAthlete | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const outbox = useOutbox(userId);
  useForgetOnLeave();
  useCornerFlags(!hidden, visible);
  useEffect(() => {
    // While the list is read, so that choosing an athlete does not wait for it.
    if (visible) void loadConversation();
  }, [visible]);

  const athlete = entry.kind === 'one' ? entry.athlete : chosen;
  const athleteId = athlete?.id;
  const setDraft = useCallback(
    (draft: Draft) => {
      if (athleteId) setDrafts((all) => ({ ...all, [athleteId]: draft }));
    },
    [athleteId],
  );

  const launcher = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const wasVisible = useRef(visible);
  const pathWhenOpen = useRef(pathname);
  useEffect(() => {
    // Closed on the same page: back to the button. A link of the chat leaves the focus to its page.
    if (wasVisible.current && !visible && pathWhenOpen.current === pathname) {
      launcher.current?.focus({ preventScroll: true });
    }
    wasVisible.current = visible;
    pathWhenOpen.current = pathname;
  }, [visible, pathname]);

  const unread = useQuery({
    ...getApiChatUnreadCountOptions(),
    enabled: !hidden,
    refetchInterval: UNREAD_POLL_MS,
    refetchOnWindowFocus: 'always',
    retry: false,
  });

  if (hidden) return null;
  const count = unread.data?.count ?? 0;
  const label = count > 0 ? `${CHAT_TITLE}, ${unreadLabel(count)}` : CHAT_TITLE;
  const Icon = visible && wide ? X : MessageCircle;

  return (
    <>
      <Tooltip label={visible ? null : CHAT_TITLE} side="left">
        <button
          ref={launcher}
          type="button"
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={visible}
          aria-controls={visible ? panelId : undefined}
          onClick={() => {
            if (visible) {
              hide();
              return;
            }
            // Whoever has several conversations starts from the list, where the new ones are.
            setChosen(null);
            show();
          }}
          className={cn(
            'fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(var(--tab-bar-space)+0.75rem)] z-30 md:right-6 md:bottom-6',
            'flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md hover:bg-primary-hover',
            'transition-[background-color,scale] duration-150 ease-out active:scale-97 motion-reduce:transition-none motion-reduce:active:scale-100',
          )}
        >
          <Icon aria-hidden className="size-6" />
          <NewsBadge
            count={count}
            label={unreadLabel(count)}
            className="absolute -top-0.5 -right-0.5"
          />
        </button>
      </Tooltip>
      {mounted && (
        <ChatPanel
          id={panelId}
          open={visible}
          wide={wide}
          title={athlete ? athlete.fullName : CHAT_TITLE}
          subtitle={athlete ? AUDIENCE : undefined}
          label={athlete ? `Conversa de ${athlete.fullName}` : CHAT_TITLE}
          launcher={launcher}
          onBack={entry.kind === 'list' && athlete ? () => setChosen(null) : undefined}
          onClose={hide}
        >
          {athlete ? (
            <Suspense
              fallback={
                <div className="p-4">
                  <LoadingNote />
                </div>
              }
            >
              <Conversation
                key={athlete.id}
                athleteId={athlete.id}
                userId={userId}
                family={family.includes(athlete.id)}
                wide={wide}
                draft={drafts[athlete.id] ?? NO_DRAFT}
                onDraft={setDraft}
                outbox={outbox}
              />
            </Suspense>
          ) : (
            <ConversationList
              userId={userId}
              search={entry.kind === 'list' && entry.search}
              onSelect={setChosen}
            />
          )}
        </ChatPanel>
      )}
    </>
  );
}

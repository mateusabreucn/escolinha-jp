import {
  getApiAssignmentsByIdFeedbackByAthleteIdComments,
  postApiAssignmentsByIdFeedbackByAthleteIdComments,
  postApiChatConversationsByAthleteIdMessages,
  type ChatAssignmentReference,
  type ChatItem,
  type FeedbackComment,
} from '@escolinha/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isNetworkFailure, messageForError, readApiError } from '@/features/auth/api-error';
import { useRefreshThread } from '@/features/trainings/use-refresh-feedback';
import { withTimeout } from '@/lib/request-timeout';
import { itemKey, mergeItems } from './timeline';
import { timelineKey, updateTimeline } from './use-timeline';

const NOT_SENT = 'Não foi enviada. Tente de novo.';
const NOT_SENT_NO_SIGNAL = 'Não foi enviada. Verifique a internet e tente de novo.';

/** The refusals whose pt-BR message the API writes for the person. */
const REFUSALS = [
  'chat_read_only',
  'rate_limited',
  'comment_locked',
  'comment_read_only',
  'feedback_not_found',
];

/** Something written here that the conversation does not show yet. */
export interface PendingItem {
  /** Made once and kept through every retry: the API stores one message per id. */
  clientId: string;
  body: string;
  /** Set when the text is a comment on this training, not a message. */
  training: ChatAssignmentReference | null;
  status: 'sending' | 'failed' | 'sent';
  error: string | null;
  /** The last try got no answer, so the API may have stored it. */
  uncertain: boolean;
  /** The newest instant the API had shown when it was written, on the API's own clock. */
  since: string;
  /** The item the API answered with, once sent. */
  storedKey: string | null;
}

/**
 * The comment route has no client id, so a comment whose answer was lost is recognised by what it
 * says: ours, on that training, with this text, and newer than anything seen before writing it.
 */
function isStoredComment(pending: PendingItem, item: ChatItem, userId: string): boolean {
  return (
    item.type === 'training_comment' &&
    item.assignment.id === pending.training?.id &&
    item.author.userId === userId &&
    item.body === pending.body &&
    item.at > pending.since
  );
}

/** Whether the conversation already shows this item, so the pending copy must go. */
function hasLanded(pending: PendingItem, items: ChatItem[], userId: string): boolean {
  return items.some(
    (item) =>
      itemKey(item) === pending.storedKey ||
      (item.type === 'message' && item.clientId === pending.clientId) ||
      (pending.status === 'failed' && pending.uncertain && isStoredComment(pending, item, userId)),
  );
}

export const stillPending = (pending: PendingItem[], items: ChatItem[], userId: string) =>
  pending.filter((item) => !hasLanded(item, items, userId));

const commentItem = (
  { id, author, body, createdAt, editedAt, deletedAt }: FeedbackComment,
  assignment: ChatAssignmentReference,
): ChatItem => ({
  type: 'training_comment',
  id,
  at: createdAt,
  author,
  body,
  editedAt,
  deletedAt,
  assignment,
});

type Outboxes = Record<string, PendingItem[]>;

/**
 * What was written and not confirmed yet, by athlete. It lives above the panel, so a message goes
 * on being sent with the chat closed, and in memory only: it ends with the session.
 */
export function useOutbox(userId: string) {
  const queryClient = useQueryClient();
  const refreshThread = useRefreshThread();
  const [outboxes, setOutboxes] = useState<Outboxes>({});
  /** One send at a time in a conversation, so messages arrive in the order they were written. */
  const queues = useRef(new Map<string, Promise<void>>());
  const session = useRef(new AbortController());
  useEffect(() => {
    const controller = new AbortController();
    session.current = controller;
    return () => controller.abort();
  }, []);

  const change = useCallback(
    (athleteId: string, update: (items: PendingItem[]) => PendingItem[]) =>
      setOutboxes((all) => {
        const before = all[athleteId] ?? [];
        const after = update(before);
        const same = after.length === before.length && after.every((item, n) => item === before[n]);
        return same ? all : { ...all, [athleteId]: after };
      }),
    [],
  );

  const deliver = useCallback(
    async (athleteId: string, pending: PendingItem) => {
      const { signal } = session.current;
      if (signal.aborted) return;
      const patch = (changes: Partial<PendingItem>) =>
        change(athleteId, (items) =>
          items.map((item) =>
            item.clientId === pending.clientId ? { ...item, ...changes } : item,
          ),
        );
      try {
        const stored = await withTimeout(
          (timed) =>
            pending.training
              ? sendComment(athleteId, pending, pending.training, userId, timed)
              : sendMessage(athleteId, pending, timed),
          signal,
        );
        // Signed out meanwhile: nothing of this conversation may be written down again.
        if (signal.aborted) return;
        await updateTimeline(queryClient, athleteId, (items) => mergeItems(items, [stored]));
        if (signal.aborted) return;
        patch({ status: 'sent', error: null, storedKey: itemKey(stored) });
        if (pending.training) void refreshThread();
      } catch (error) {
        if (signal.aborted) return;
        const fallback = isNetworkFailure(error) ? NOT_SENT_NO_SIGNAL : NOT_SENT;
        patch({
          status: 'failed',
          error: messageForError(error, REFUSALS, fallback),
          uncertain: isUncertain(error),
        });
        // A refusal means what is on screen is old: who may write is asked again now.
        if (readApiError(error)) {
          void queryClient.invalidateQueries({ queryKey: timelineKey(athleteId) });
        }
      }
    },
    [change, queryClient, refreshThread, userId],
  );

  const enqueue = useCallback(
    (athleteId: string, pending: PendingItem) => {
      const before = queues.current.get(athleteId) ?? Promise.resolve();
      queues.current.set(
        athleteId,
        before.then(() => deliver(athleteId, pending)),
      );
    },
    [deliver],
  );

  const send = useCallback(
    (
      athleteId: string,
      written: { body: string; training: ChatAssignmentReference | null; since: string },
    ) => {
      const pending: PendingItem = {
        ...written,
        clientId: crypto.randomUUID(),
        status: 'sending',
        error: null,
        uncertain: false,
        storedKey: null,
      };
      change(athleteId, (items) => [...items, pending]);
      enqueue(athleteId, pending);
    },
    [change, enqueue],
  );

  const retry = useCallback(
    (athleteId: string, pending: PendingItem) => {
      change(athleteId, (items) =>
        items.map((item) =>
          item.clientId === pending.clientId ? { ...item, status: 'sending', error: null } : item,
        ),
      );
      enqueue(athleteId, pending);
    },
    [change, enqueue],
  );

  const discard = useCallback(
    (athleteId: string, clientId: string) =>
      change(athleteId, (items) => items.filter((item) => item.clientId !== clientId)),
    [change],
  );

  /** Forgets what the conversation already shows. */
  const settle = useCallback(
    (athleteId: string, items: ChatItem[]) =>
      change(athleteId, (pending) => stillPending(pending, items, userId)),
    [change, userId],
  );

  return { outboxes, send, retry, discard, settle };
}

/** No answer, or an answer that says nothing about what was stored (a proxy's error page, a 5xx). */
function isUncertain(error: unknown): boolean {
  const code = readApiError(error)?.code;
  return code === undefined || code === 'internal_error';
}

async function sendMessage(
  athleteId: string,
  { clientId, body }: PendingItem,
  signal: AbortSignal,
) {
  const { data } = await postApiChatConversationsByAthleteIdMessages({
    path: { athleteId },
    body: { clientId, body },
    signal,
    throwOnError: true,
  });
  return data;
}

async function sendComment(
  athleteId: string,
  pending: PendingItem,
  training: ChatAssignmentReference,
  userId: string,
  signal: AbortSignal,
): Promise<ChatItem> {
  const path = { id: training.id, athleteId };
  if (pending.uncertain) {
    const { data } = await getApiAssignmentsByIdFeedbackByAthleteIdComments({
      path,
      signal,
      throwOnError: true,
    });
    const stored = data.comments
      .map((comment) => commentItem(comment, training))
      .find((item) => isStoredComment(pending, item, userId));
    if (stored) return stored;
  }
  const { data } = await postApiAssignmentsByIdFeedbackByAthleteIdComments({
    path,
    body: { body: pending.body },
    signal,
    throwOnError: true,
  });
  return commentItem(data, training);
}

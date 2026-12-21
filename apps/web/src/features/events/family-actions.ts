import {
  postApiEventsByIdJoinMutation,
  postApiEventsByIdSeenMutation,
  putApiParticipationsByIdRsvpMutation,
} from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useEffect } from 'react';
import { toast } from '@/components/ui/sonner';
import { useInvalidateFamilyEvents, useInvalidateParticipants } from './event-queries';
import { ACTION_ERROR, eventErrorMessage } from './labels';

/** After an answer or a new participation: the agenda, the notices and the event are read again. */
function useAfterAnswer() {
  const family = useInvalidateFamilyEvents();
  const participants = useInvalidateParticipants();
  return () => {
    participants();
    return family();
  };
}

/** "Participar". Whoever just joined has seen the event: it is not announced to them as new. */
export function useJoinEvent(eventId: string) {
  const refresh = useAfterAnswer();
  const seen = useMutation(postApiEventsByIdSeenMutation());
  return useMutation({
    ...postApiEventsByIdJoinMutation(),
    onSuccess: async () => {
      // A failure only leaves "Nova" until the event is opened.
      await seen.mutateAsync({ path: { id: eventId } }).catch(() => undefined);
      await refresh();
    },
    // A refusal means the screen is stale (the event started, was cancelled…).
    onError: (error) => {
      toast.error(eventErrorMessage(error, ACTION_ERROR));
      return refresh();
    },
  });
}

/** "Vou" and "Não vou". */
export function useAnswer() {
  const refresh = useAfterAnswer();
  return useMutation({
    ...putApiParticipationsByIdRsvpMutation(),
    onSuccess: refresh,
    onError: (error) => {
      toast.error(eventErrorMessage(error, ACTION_ERROR));
      return refresh();
    },
  });
}

/** Opening an event one takes part in clears its "Nova" (M7-D12). */
export function useMarkSeen(eventId: string, participates: boolean) {
  const family = useInvalidateFamilyEvents();
  const { mutate } = useMutation({ ...postApiEventsByIdSeenMutation(), onSuccess: family });
  useEffect(() => {
    if (participates) mutate({ path: { id: eventId } });
  }, [eventId, participates, mutate]);
}

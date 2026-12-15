import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

/** Both weeks, both news counts and the answers of an assignment: where "new" and "answered" show. */
const NEWS_QUERIES = [
  'getApiAthletesByIdWeek',
  'getApiAthletesByIdNews',
  'getApiAssignmentsWeek',
  'getApiAssignmentsNews',
  'getApiAssignmentsByIdFeedback',
];
const THREAD_QUERY = 'getApiAssignmentsByIdFeedbackByAthleteIdComments';

function useInvalidateWhere(matches: (id: string) => boolean) {
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      queryClient.invalidateQueries({
        predicate: ({ queryKey }) => {
          const first: unknown = queryKey[0];
          const id =
            typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
          return typeof id === 'string' && matches(id);
        },
      }),
    [queryClient, matches],
  );
}

const isNews = (id: string) => NEWS_QUERIES.includes(id);
const isThreadOrNews = (id: string) => id === THREAD_QUERY || isNews(id);
const isTouchedByAnAnswer = (id: string) =>
  id === 'getApiAthletesByIdWeek' ||
  id === 'getApiAthletesByIdNews' ||
  id.startsWith('getApiAssignments') ||
  id.startsWith('getApiTrainings');

/** After something was seen or read. Never refetches a thread, so reading one cannot loop. */
export function useRefreshNews() {
  return useInvalidateWhere(isNews);
}

/** After a comment is written, changed or refused. */
export function useRefreshThread() {
  return useInvalidateWhere(isThreadOrNews);
}

/** After an answer is sent or refused: it also locks the training's content (M5-D6). */
export function useRefreshAnswer() {
  return useInvalidateWhere(isTouchedByAnAnswer);
}

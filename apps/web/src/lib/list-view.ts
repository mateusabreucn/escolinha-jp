import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { NavigationType, useLocation, useNavigationType } from 'react-router';

/*
 * The view of a list, kept for the way back from a record. Filters and page live in the address;
 * the search text never does, since it can be a name or a CPF. It stays in the query cache: in
 * memory only, per user, and dropped by `queryClient.clear()` on every public page (sign-out, an
 * ended session, the next sign-in).
 */

type ListName = 'athletes' | 'enrollments';

interface SavedView {
  /** The `location.search` the text belongs to. */
  query: string;
  search: string;
}

/** Set on the history entry of a "back to the list" link, which asks for the view as it was. */
const RESTORE = { restoreList: true };

const keyOf = (userId: string | null, list: ListName) => ['list-view', userId, list];

function read(queryClient: QueryClient, userId: string | null, list: ListName) {
  return queryClient.getQueryData<SavedView>(keyOf(userId, list));
}

/**
 * The search text of a list. It comes back through the browser's back button and through
 * `useListBackLink`; a new visit (the menu) starts empty.
 */
export function useKeptSearch(list: ListName, userId: string | null) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const query = location.search;
  const state = location.state as Partial<typeof RESTORE> | null;
  const navigationType = useNavigationType();

  const [search, setSearch] = useState(() => {
    const goingBack = navigationType === NavigationType.Pop || state?.restoreList === true;
    const saved = read(queryClient, userId, list);
    return goingBack && saved?.query === query ? saved.search : '';
  });

  useEffect(() => {
    // Nothing observes this entry: without this it would be collected after five minutes.
    queryClient.setQueryDefaults(['list-view'], { gcTime: Infinity });
    queryClient.setQueryData<SavedView>(keyOf(userId, list), { query, search });
  }, [queryClient, userId, list, query, search]);

  return [search, setSearch] as const;
}

/** The `Link` props that go back to a list as it was left. */
export function useListBackLink(list: ListName, path: string, userId: string | null) {
  const queryClient = useQueryClient();
  return { to: path + (read(queryClient, userId, list)?.query ?? ''), state: RESTORE };
}

/** A page number from the address; anything else, or past what the API takes, is page 1. */
export function parsePage(value: string | null): number {
  const page = /^[1-9]\d*$/.test(value ?? '') ? Number(value) : 1;
  return page <= 100_000 ? page : 1;
}

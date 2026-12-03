import {
  getApiCatalogsCategoriesOptions,
  getApiCatalogsModalitiesOptions,
  getApiCatalogsTechnicalLevelsOptions,
  type CatalogModality,
} from '@escolinha/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

/**
 * A group's roster and coaches decide who is reached by its trainings and which athletes a coach
 * sees, so the weeks, the scheduled trainings and "Atletas" change with it.
 */
const SHOWS_GROUPS = ['getApiGroups', 'getApiAssignments', 'getApiTrainings', 'getApiAthletes'];

/** Refetches every cached query that depends on a group, after any change to one. */
export function useInvalidateGroups() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      predicate: ({ queryKey }) => {
        const first: unknown = queryKey[0];
        const id =
          typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
        return typeof id === 'string' && SHOWS_GROUPS.some((prefix) => id.startsWith(prefix));
      },
    });
}

/** The active catalogs the hints and the picker filters offer. */
export function useGroupCatalogs() {
  const levels = useQuery({ ...getApiCatalogsTechnicalLevelsOptions(), retry: false });
  const categories = useQuery({ ...getApiCatalogsCategoriesOptions(), retry: false });
  const modalities = useQuery({ ...getApiCatalogsModalitiesOptions(), retry: false });
  const queries = [levels, categories, modalities];
  return {
    levels: levels.data ?? [],
    categories: categories.data ?? [],
    modalities: modalities.data ?? [],
    ready: queries.every((query) => query.isSuccess),
    failed: queries.some((query) => query.isError),
    refetch: () => Promise.all(queries.map((query) => query.refetch())),
  };
}

/** `Corridas › 100 m` for a child modality, the plain name for a top-level one. */
export function modalityOptions(rows: readonly CatalogModality[]): { id: string; label: string }[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return rows
    .map((row) => {
      const parent = row.parentId === null ? undefined : byId.get(row.parentId);
      return { id: row.id, label: parent ? `${parent.name} › ${row.name}` : row.name };
    })
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}

export function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

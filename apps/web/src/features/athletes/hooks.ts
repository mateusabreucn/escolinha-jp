import {
  getApiCatalogsCategoriesOptions,
  getApiCatalogsModalitiesOptions,
  getApiCatalogsTechnicalLevelsOptions,
  type CatalogModality,
} from '@escolinha/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';

/** Refetches every cached athlete query: the list, one profile and its history. */
export function useInvalidateAthletes() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      predicate: ({ queryKey }) => {
        const first: unknown = queryKey[0];
        const id =
          typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
        return typeof id === 'string' && id.startsWith('getApiAthletes');
      },
    });
}

/** The active catalogs the filters and the sport dialogs offer. */
export function useAthleteCatalogs() {
  const levels = useQuery({ ...getApiCatalogsTechnicalLevelsOptions(), retry: false });
  const categories = useQuery({ ...getApiCatalogsCategoriesOptions(), retry: false });
  const modalities = useQuery({ ...getApiCatalogsModalitiesOptions(), retry: false });
  return { levels, categories, modalities };
}

/** `Corridas › 100 m` for a child modality, the plain name for a top-level one. */
export function modalityOptionLabels(
  rows: readonly CatalogModality[],
): { id: string; label: string }[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return rows
    .map((row) => {
      const parent = row.parentId === null ? undefined : byId.get(row.parentId);
      return { id: row.id, label: parent ? `${parent.name} › ${row.name}` : row.name };
    })
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}

import {
  getApiCatalogsModalitiesOptions,
  type CatalogModality,
  type EnrollmentOptions,
} from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'pt-BR');

/**
 * The modalities catalog in the two-level shape the form sections and the review block read
 * (`EnrollmentOptions['modalities']`). A child whose parent is missing is shown at the top level, so
 * no modality disappears.
 */
export function toModalityTree(
  modalities: readonly CatalogModality[],
): EnrollmentOptions['modalities'] {
  const ids = new Set(modalities.map((modality) => modality.id));
  return modalities
    .filter((modality) => modality.parentId === null || !ids.has(modality.parentId))
    .sort(byName)
    .map((root) => ({
      id: root.id,
      name: root.name,
      children: modalities
        .filter((child) => child.parentId === root.id)
        .sort(byName)
        .map((child) => ({ id: child.id, name: child.name })),
    }));
}

/**
 * The modalities catalog, for the names of the modalities an enrollment lists (the enrollment only
 * keeps ids) and for the edit form. `all` includes inactive ones, so a name never turns into an id; `rows` is the flat list.
 */
export function useModalityOptions() {
  const query = useQuery({
    ...getApiCatalogsModalitiesOptions({ query: { includeInactive: 'true' } }),
    retry: false,
  });
  const rows = query.data;
  const all = useMemo(() => toModalityTree(rows ?? []), [rows]);
  return { query, rows: rows ?? [], all };
}

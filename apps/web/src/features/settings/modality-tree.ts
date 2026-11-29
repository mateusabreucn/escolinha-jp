import type { CatalogModality } from '@escolinha/api-client';
import type { Row } from './catalog-list';

const byName = (a: CatalogModality, b: CatalogModality) => a.name.localeCompare(b.name, 'pt-BR');

/**
 * The two-level tree of the given modalities. A child whose parent is not in the list (for
 * example an inactive parent that is hidden) is shown at the top level, so nothing disappears.
 */
export function buildModalityTree(modalities: CatalogModality[]): Row<CatalogModality>[] {
  const ids = new Set(modalities.map((modality) => modality.id));
  const isRoot = (modality: CatalogModality) =>
    modality.parentId === null || !ids.has(modality.parentId);
  return modalities
    .filter(isRoot)
    .sort(byName)
    .map((item) => {
      const children = modalities
        .filter((child) => child.parentId === item.id)
        .sort(byName)
        .map((child) => ({ item: child }));
      return children.length > 0 ? { item, children } : { item };
    });
}

/** Every modality with its full name ("Corrida › Velocidade"), in tree order. */
export function modalityPaths(modalities: CatalogModality[]): { id: string; path: string }[] {
  const byId = new Map(modalities.map((modality) => [modality.id, modality]));
  const pathOf = (modality: CatalogModality) => {
    const parent = modality.parentId === null ? undefined : byId.get(modality.parentId);
    return parent ? `${parent.name} › ${modality.name}` : modality.name;
  };
  const flat: CatalogModality[] = [];
  for (const { item, children } of buildModalityTree(modalities)) {
    flat.push(item, ...(children?.map((child) => child.item) ?? []));
  }
  return flat.map((modality) => ({ id: modality.id, path: pathOf(modality) }));
}

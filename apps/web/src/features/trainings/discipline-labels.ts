import type { CatalogDiscipline } from '@escolinha/api-client';

export const DISCIPLINE_LABEL = 'Prova (para recordes)';
export const NO_DISCIPLINE = 'Nenhuma prova';
/** A linked discipline the actor's catalogue does not list: it was deactivated. */
export const INACTIVE_DISCIPLINE = 'Prova desativada';

/** What a linked discipline is called; `catalog` is `undefined` while it cannot be read. */
export function disciplineName(
  id: string | null,
  catalog: readonly CatalogDiscipline[] | undefined,
): string {
  if (id === null) return 'nenhuma';
  if (!catalog) return 'vinculada';
  const found = catalog.find((discipline) => discipline.id === id);
  if (!found) return INACTIVE_DISCIPLINE;
  return found.active ? found.name : `${found.name} (desativada)`;
}

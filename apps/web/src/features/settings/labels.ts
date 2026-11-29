import type { CatalogDiscipline, CatalogDocumentType } from '@escolinha/api-client';

export const NO_ACCESS = 'Você não tem permissão para ver esta página.';
export const GENERIC_CATALOG_ERROR = 'Não foi possível concluir a ação. Tente novamente.';

/** API codes of the catalogs API whose pt-BR `message` is shown as it comes. */
export const CATALOG_ERROR_CODES = [
  'overlapping_range',
  'invalid_range',
  'invalid_parent',
  'invalid_modality',
  'not_found',
  'validation_failed',
  'forbidden',
];

/** pt-BR label of every measurement; a new value in the API fails to compile until labelled. */
export const measurementLabels: Record<CatalogDiscipline['measurement'], string> = {
  time: 'Tempo',
  distance: 'Distância',
  height: 'Altura',
  points: 'Pontos',
};

export const MEASUREMENTS = Object.keys(measurementLabels) as CatalogDiscipline['measurement'][];

export const betterLabels: Record<CatalogDiscipline['better'], string> = {
  lower: 'Menor é melhor',
  higher: 'Maior é melhor',
};

export const BETTER_DIRECTIONS = Object.keys(betterLabels) as CatalogDiscipline['better'][];

export const requirementLabels: Record<CatalogDocumentType['requirement'], string> = {
  enrollment: 'Inscrição',
  competition: 'Competição',
  optional: 'Opcional',
};

export const REQUIREMENTS = Object.keys(requirementLabels) as CatalogDocumentType['requirement'][];

/** "Até 11 anos", "12 a 13 anos", "23 anos ou mais"; no limits at all means every age. */
export function ageRangeLabel(ageMin: number | null, ageMax: number | null): string {
  if (ageMin === null && ageMax === null) return 'Todas as idades';
  if (ageMin === null) return `Até ${ageMax} anos`;
  if (ageMax === null) return `${ageMin} anos ou mais`;
  if (ageMin === ageMax) return `${ageMin} ${ageMin === 1 ? 'ano' : 'anos'}`;
  return `${ageMin} a ${ageMax} anos`;
}

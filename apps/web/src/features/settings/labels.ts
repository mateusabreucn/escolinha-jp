import type { CatalogDiscipline, CatalogDocumentType } from '@escolinha/api-client';

/** The way back of every screen under "Configurações". */
export const BACK_TO_SETTINGS = { to: '/configuracoes', label: 'Voltar às configurações' };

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
  // Disciplines (M7-D15)
  'invalid_kind',
  'distance_not_allowed',
  'discipline_in_use',
];

/** pt-BR label of every measurement; a new value in the API fails to compile until labelled. */
export const measurementLabels: Record<CatalogDiscipline['measurement'], string> = {
  time: 'Tempo',
  distance: 'Distância',
  height: 'Altura',
  points: 'Pontos',
};

export const MEASUREMENTS = Object.keys(measurementLabels) as CatalogDiscipline['measurement'][];

export const kindLabels: Record<CatalogDiscipline['kind'], string> = {
  individual: 'Individual',
  relay: 'Revezamento',
  combined: 'Prova combinada',
};

export const KINDS = Object.keys(kindLabels) as CatalogDiscipline['kind'][];

/** The distance of a flat running event, written as the athletes read it: `1.000 m`. */
export const distanceLabel = (distanceM: number) => `${distanceM.toLocaleString('pt-BR')} m`;

/** Where a row came from: the CBAt programme, an extra record distance or the club's own. */
export function disciplineOriginLabel(discipline: Pick<CatalogDiscipline, 'official' | 'code'>) {
  if (discipline.official) return 'Oficial CBAt';
  return discipline.code === null ? 'Cadastrada pela gestão' : 'Distância extra de recordes';
}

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

import type { AthleteWeek } from '@escolinha/api-client';

export const TRAININGS_TAB_LABEL = 'Treinos';

/** The group a training came through; an individual one says so. */
export function groupName({ group }: Pick<AthleteWeek['assignments'][number], 'group'>): string {
  return group?.name ?? 'Treino individual';
}

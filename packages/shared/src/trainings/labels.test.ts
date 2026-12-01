import { describe, expect, it } from 'vitest';
import {
  BLOCK_KINDS,
  GROUP_COACH_ROLES,
  MOODS,
  TRAINING_MODES,
  blockKindLabels,
  groupCoachRoleLabels,
  moodLabels,
  trainingModeLabels,
} from './labels.js';

describe('M5 enums', () => {
  it('mirror the DBML values and order', () => {
    expect(GROUP_COACH_ROLES).toEqual(['lead', 'assistant']);
    expect(TRAINING_MODES).toEqual(['prescribed', 'pdf']);
    expect(BLOCK_KINDS).toEqual(['warmup', 'drills', 'main', 'cooldown']);
    expect(MOODS).toEqual(['exhausted', 'ok', 'good', 'great']);
  });

  it('label every value in pt-BR', () => {
    expect(blockKindLabels).toEqual({
      warmup: 'Aquecimento',
      drills: 'Educativos',
      main: 'Parte principal',
      cooldown: 'Volta à calma',
    });
    for (const [values, labels] of [
      [GROUP_COACH_ROLES, groupCoachRoleLabels],
      [TRAINING_MODES, trainingModeLabels],
      [MOODS, moodLabels],
    ] as const) {
      for (const value of values) {
        const label = (labels as Record<string, string>)[value];
        expect(label).toBeTruthy();
        expect(label).not.toMatch(/[._]/);
      }
    }
  });
});

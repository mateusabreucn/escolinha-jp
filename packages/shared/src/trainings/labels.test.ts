import { describe, expect, it } from 'vitest';
import {
  BLOCK_KINDS,
  MOODS,
  TRAINING_MODES,
  blockKindLabels,
  moodLabels,
  trainingModeLabels,
} from './labels.js';

describe('M5 enums', () => {
  it('mirror the DBML values and order', () => {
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

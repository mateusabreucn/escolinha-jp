import type { DisciplineKind, Measurement, Sex } from '@escolinha/shared';

/**
 * The CBAt seed data (M7-D15), copied from
 * `docs/superpowers/specs/2026-12-07-m7-cbat-catalogue.md`. The seed tests read that file and
 * compare it with what lands in the database: change both together.
 */

export interface CatalogueModality {
  code: string;
  name: string;
  /** Parent code; parents come first in the list. */
  parent: string | null;
}

const modality = (code: string, name: string, parent: string | null): CatalogueModality => ({
  code,
  name,
  parent,
});

export const MODALITIES: CatalogueModality[] = [
  modality('running', 'Corrida', null),
  modality('sprints', 'Velocidade', 'running'),
  modality('middle_distance', 'Meio-fundo', 'running'),
  modality('long_distance', 'Fundo', 'running'),
  modality('hurdles', 'Barreiras', 'running'),
  modality('steeplechase', 'Obstáculos', 'running'),
  modality('race_walk', 'Marcha atlética', 'running'),
  modality('relays', 'Revezamentos', 'running'),
  modality('road', 'Corrida de rua', 'running'),
  modality('field', 'Campo', null),
  modality('jumps', 'Saltos', 'field'),
  modality('throws', 'Arremessos', 'field'),
  modality('launches', 'Lançamentos', 'field'),
  modality('combined', 'Provas combinadas', null),
];

export interface CatalogueDiscipline {
  code: string;
  name: string;
  /** Modality code. */
  modality: string;
  kind: DisciplineKind;
  measurement: Measurement;
  better: 'lower' | 'higher';
  /** Flat runs only. */
  distanceM: number | null;
  windMeasured: boolean;
  official: boolean;
}

function discipline(
  code: string,
  name: string,
  modalityCode: string,
  extra: Partial<CatalogueDiscipline> = {},
): CatalogueDiscipline {
  const measurement = extra.measurement ?? 'time';
  return {
    code,
    name,
    modality: modalityCode,
    kind: 'individual',
    measurement,
    better: measurement === 'time' ? 'lower' : 'higher',
    distanceM: null,
    windMeasured: false,
    official: true,
    ...extra,
  };
}

const WIND = { windMeasured: true } as const;
const RELAY = { kind: 'relay' } as const;
const DISTANCE = { measurement: 'distance' } as const;
const HEIGHT = { measurement: 'height' } as const;
const COMBINED = { kind: 'combined', measurement: 'points' } as const;

const flat = (
  code: string,
  name: string,
  modalityCode: string,
  distanceM: number,
  extra: Partial<CatalogueDiscipline> = {},
) => discipline(code, name, modalityCode, { distanceM, ...extra });

export const DISCIPLINES: CatalogueDiscipline[] = [
  // Flat runs
  flat('run_60', '60 m', 'sprints', 60, WIND),
  flat('run_75', '75 m', 'sprints', 75),
  flat('run_100', '100 m', 'sprints', 100, WIND),
  flat('run_150', '150 m', 'sprints', 150),
  flat('run_200', '200 m', 'sprints', 200, WIND),
  flat('run_250', '250 m', 'sprints', 250),
  flat('run_400', '400 m', 'sprints', 400),
  flat('run_800', '800 m', 'middle_distance', 800),
  flat('run_1000', '1.000 m', 'middle_distance', 1000),
  flat('run_1500', '1.500 m', 'middle_distance', 1500),
  flat('run_2000', '2.000 m', 'middle_distance', 2000),
  flat('run_3000', '3.000 m', 'long_distance', 3000),
  flat('run_5000', '5.000 m', 'long_distance', 5000),
  flat('run_10000', '10.000 m', 'long_distance', 10000),

  // Hurdles
  discipline('hurdles_60_762', '60 m c/ barreiras (76,2 cm)', 'hurdles', WIND),
  discipline('hurdles_80_762', '80 m c/ barreiras (76,2 cm)', 'hurdles'),
  discipline('hurdles_100_762', '100 m c/ barreiras (76,2 cm)', 'hurdles', WIND),
  discipline('hurdles_100_838', '100 m c/ barreiras (83,8 cm)', 'hurdles', WIND),
  discipline('hurdles_110_914', '110 m c/ barreiras (91,4 cm)', 'hurdles', WIND),
  discipline('hurdles_110_991', '110 m c/ barreiras (99,1 cm)', 'hurdles', WIND),
  discipline('hurdles_110_1067', '110 m c/ barreiras (106,7 cm)', 'hurdles', WIND),
  discipline('hurdles_300_762', '300 m c/ barreiras (76,2 cm)', 'hurdles'),
  discipline('hurdles_300_914', '300 m c/ barreiras (91,4 cm)', 'hurdles'),
  discipline('hurdles_400_762', '400 m c/ barreiras (76,2 cm)', 'hurdles'),
  discipline('hurdles_400_838', '400 m c/ barreiras (83,8 cm)', 'hurdles'),
  discipline('hurdles_400_914', '400 m c/ barreiras (91,4 cm)', 'hurdles'),

  // Steeplechase
  discipline('steeple_1500_762', '1.500 m c/ obstáculos (76,2 cm)', 'steeplechase'),
  discipline('steeple_2000_762', '2.000 m c/ obstáculos (76,2 cm)', 'steeplechase'),
  discipline('steeple_2000_838', '2.000 m c/ obstáculos (83,8 cm)', 'steeplechase'),
  discipline('steeple_3000_762', '3.000 m c/ obstáculos (76,2 cm)', 'steeplechase'),
  discipline('steeple_3000_914', '3.000 m c/ obstáculos (91,4 cm)', 'steeplechase'),

  // Race walk
  discipline('walk_2000', 'Marcha atlética 2.000 m', 'race_walk'),
  discipline('walk_3000', 'Marcha atlética 3.000 m', 'race_walk'),
  discipline('walk_5000', 'Marcha atlética 5.000 m', 'race_walk'),
  discipline('walk_10000', 'Marcha atlética 10.000 m', 'race_walk'),
  discipline('walk_half_marathon', 'Marcha atlética – meia maratona', 'race_walk'),
  discipline('walk_marathon', 'Marcha atlética – maratona', 'race_walk'),

  // Relays
  discipline('relay_5x60', 'Revezamento 5x60 m', 'relays', RELAY),
  discipline('relay_4x75', 'Revezamento 4x75 m', 'relays', RELAY),
  discipline('relay_4x100', 'Revezamento 4x100 m', 'relays', RELAY),
  discipline('relay_4x400', 'Revezamento 4x400 m', 'relays', RELAY),
  discipline('relay_4x100_mixed', 'Revezamento 4x100 m misto', 'relays', RELAY),
  discipline('relay_4x400_mixed', 'Revezamento 4x400 m misto', 'relays', RELAY),

  // Jumps
  discipline('long_jump', 'Salto em distância', 'jumps', { ...DISTANCE, ...WIND }),
  discipline('triple_jump', 'Salto triplo', 'jumps', { ...DISTANCE, ...WIND }),
  discipline('high_jump', 'Salto em altura', 'jumps', HEIGHT),
  discipline('pole_vault', 'Salto com vara', 'jumps', HEIGHT),

  // Throws
  discipline('shot_3000', 'Arremesso do peso 3 kg', 'throws', DISTANCE),
  discipline('shot_4000', 'Arremesso do peso 4 kg', 'throws', DISTANCE),
  discipline('shot_5000', 'Arremesso do peso 5 kg', 'throws', DISTANCE),
  discipline('shot_6000', 'Arremesso do peso 6 kg', 'throws', DISTANCE),
  discipline('shot_7260', 'Arremesso do peso 7,26 kg', 'throws', DISTANCE),
  discipline('discus_0750', 'Lançamento do disco 750 g', 'launches', DISTANCE),
  discipline('discus_1000', 'Lançamento do disco 1 kg', 'launches', DISTANCE),
  discipline('discus_1500', 'Lançamento do disco 1,5 kg', 'launches', DISTANCE),
  discipline('discus_1750', 'Lançamento do disco 1,75 kg', 'launches', DISTANCE),
  discipline('discus_2000', 'Lançamento do disco 2 kg', 'launches', DISTANCE),
  discipline('javelin_400', 'Lançamento do dardo 400 g', 'launches', DISTANCE),
  discipline('javelin_500', 'Lançamento do dardo 500 g', 'launches', DISTANCE),
  discipline('javelin_600', 'Lançamento do dardo 600 g', 'launches', DISTANCE),
  discipline('javelin_700', 'Lançamento do dardo 700 g', 'launches', DISTANCE),
  discipline('javelin_800', 'Lançamento do dardo 800 g', 'launches', DISTANCE),
  discipline('hammer_2000', 'Lançamento do martelo 2 kg', 'launches', DISTANCE),
  discipline('hammer_3000', 'Lançamento do martelo 3 kg', 'launches', DISTANCE),
  discipline('hammer_4000', 'Lançamento do martelo 4 kg', 'launches', DISTANCE),
  discipline('hammer_5000', 'Lançamento do martelo 5 kg', 'launches', DISTANCE),
  discipline('hammer_6000', 'Lançamento do martelo 6 kg', 'launches', DISTANCE),
  discipline('hammer_7260', 'Lançamento do martelo 7,26 kg', 'launches', DISTANCE),

  // Combined events
  discipline('tetrathlon_f', 'Tetratlo feminino', 'combined', COMBINED),
  discipline('tetrathlon_m', 'Tetratlo masculino', 'combined', COMBINED),
  discipline('pentathlon_f', 'Pentatlo feminino', 'combined', COMBINED),
  discipline('hexathlon_m', 'Hexatlo masculino', 'combined', COMBINED),
  discipline('heptathlon_f', 'Heptatlo', 'combined', COMBINED),
  discipline('decathlon_m', 'Decatlo', 'combined', COMBINED),

  // Extra record distances, outside the CBAt programme
  flat('run_30', '30 m', 'sprints', 30, { official: false }),
  flat('run_40', '40 m', 'sprints', 40, { official: false }),
  flat('run_50', '50 m', 'sprints', 50, { official: false, ...WIND }),
  flat('run_300', '300 m', 'sprints', 300, { official: false }),
  flat('run_600', '600 m', 'middle_distance', 600, { official: false }),
  flat('road_half_marathon', 'Meia maratona (21,1 km)', 'road', 21097, { official: false }),
  flat('road_marathon', 'Maratona (42,195 km)', 'road', 42195, { official: false }),
];

const RELAYS = ['relay_4x100', 'relay_4x400', 'relay_4x100_mixed', 'relay_4x400_mixed'];
const JUMPS = ['long_jump', 'triple_jump', 'high_jump', 'pole_vault'];

const SUB20_RUNS = ['run_100', 'run_200', 'run_400', 'run_800', 'run_1500', 'run_3000', 'run_5000'];
const SUB23_RUNS = [
  'run_100',
  'run_200',
  'run_400',
  'run_800',
  'run_1500',
  'run_5000',
  'run_10000',
];

const words = (list: string) => list.trim().split(/\s+/);

const SUB23_MALE = [
  ...SUB23_RUNS,
  ...words('hurdles_110_1067 hurdles_400_914 steeple_3000_914 walk_half_marathon walk_marathon'),
  ...RELAYS,
  ...JUMPS,
  ...words('shot_7260 discus_2000 javelin_800 hammer_7260 decathlon_m'),
];
const SUB23_FEMALE = [
  ...SUB23_RUNS,
  ...words('hurdles_100_838 hurdles_400_762 steeple_3000_762 walk_half_marathon walk_marathon'),
  ...RELAYS,
  ...JUMPS,
  ...words('shot_4000 discus_1000 javelin_600 hammer_4000 heptathlon_f'),
];

/** The N12 programme by category code. Iniciação has none. */
export const PROGRAMME: Record<string, Record<Sex, string[]>> = {
  u14: {
    male: words(`run_60 run_150 run_800 run_1500 hurdles_80_762 walk_2000 relay_5x60 long_jump
      high_jump pole_vault shot_3000 discus_0750 javelin_500 hammer_3000 tetrathlon_m`),
    female: words(`run_60 run_150 run_800 run_1500 hurdles_60_762 walk_2000 relay_5x60 long_jump
      high_jump pole_vault shot_3000 discus_0750 javelin_400 hammer_2000 tetrathlon_f`),
  },
  u16: {
    male: words(`run_75 run_250 run_1000 run_2000 hurdles_100_838 hurdles_300_762 steeple_1500_762
      walk_5000 relay_4x75 long_jump triple_jump high_jump pole_vault shot_4000 discus_1000
      javelin_600 hammer_4000 hexathlon_m`),
    female: words(`run_75 run_250 run_1000 run_2000 hurdles_80_762 hurdles_300_762 steeple_1500_762
      walk_3000 relay_4x75 long_jump triple_jump high_jump pole_vault shot_3000 discus_0750
      javelin_500 hammer_3000 pentathlon_f`),
  },
  u18: {
    male: [
      ...words(`run_100 run_200 run_400 run_800 run_1500 run_3000 hurdles_110_914 hurdles_400_838
        steeple_2000_838 walk_10000`),
      ...RELAYS,
      ...JUMPS,
      ...words('shot_5000 discus_1500 javelin_700 hammer_5000 decathlon_m'),
    ],
    female: [
      ...words(`run_100 run_200 run_400 run_800 run_1500 run_3000 hurdles_100_762 hurdles_400_762
        steeple_2000_762 walk_5000`),
      ...RELAYS,
      ...JUMPS,
      ...words('shot_3000 discus_1000 javelin_500 hammer_3000 heptathlon_f'),
    ],
  },
  u20: {
    male: [
      ...SUB20_RUNS,
      ...words('hurdles_110_991 hurdles_400_914 steeple_3000_914 walk_10000'),
      ...RELAYS,
      ...JUMPS,
      ...words('shot_6000 discus_1750 javelin_800 hammer_6000 decathlon_m'),
    ],
    female: [
      ...SUB20_RUNS,
      ...words('hurdles_100_838 hurdles_400_762 steeple_3000_762 walk_10000'),
      ...RELAYS,
      ...JUMPS,
      ...words('shot_4000 discus_1000 javelin_600 hammer_4000 heptathlon_f'),
    ],
  },
  u23: { male: SUB23_MALE, female: SUB23_FEMALE },
  adult: {
    male: [...SUB23_MALE, 'hurdles_300_914'],
    female: [...SUB23_FEMALE, 'hurdles_300_762'],
  },
};

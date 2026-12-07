import { describe, expect, it } from 'vitest';
import { suggestDisciplines, type SuggestionDiscipline } from './suggest-disciplines.js';

// Codes and names from the CBAt catalogue (2026-12-07-m7-cbat-catalogue.md §3).
const discipline = (
  code: string | null,
  name: string,
  measurement: SuggestionDiscipline['measurement'],
  distanceM: number | null = null,
  extra: Partial<SuggestionDiscipline> = {},
): SuggestionDiscipline => ({
  code,
  name,
  measurement,
  distanceM,
  kind: 'individual',
  active: true,
  ...extra,
});

const catalogue = [
  discipline('run_60', '60 m', 'time', 60),
  discipline('run_80_custom', '80 m', 'time', 80),
  discipline('run_100', '100 m', 'time', 100),
  discipline('run_400', '400 m', 'time', 400),
  discipline('run_1000', '1.000 m', 'time', 1000),
  discipline('run_1500', '1.500 m', 'time', 1500),
  discipline('run_5000', '5.000 m', 'time', 5000),
  discipline('hurdles_80_762', '80 m c/ barreiras (76,2 cm)', 'time'),
  discipline('hurdles_100_762', '100 m c/ barreiras (76,2 cm)', 'time'),
  discipline('hurdles_100_838', '100 m c/ barreiras (83,8 cm)', 'time'),
  discipline(null, '80 m com barreiras (68 cm)', 'time'),
  discipline('relay_4x100', 'Revezamento 4x100 m', 'time', 100, { kind: 'relay' }),
  discipline('long_jump', 'Salto em distância', 'distance'),
  discipline('triple_jump', 'Salto triplo', 'distance'),
  discipline('high_jump', 'Salto em altura', 'height'),
  discipline('pole_vault', 'Salto com vara', 'height'),
  discipline('shot_3000', 'Arremesso do peso 3 kg', 'distance'),
  discipline('shot_4000', 'Arremesso do peso 4 kg', 'distance'),
  discipline('discus_1000', 'Lançamento do disco 1 kg', 'distance'),
  discipline('javelin_600', 'Lançamento do dardo 600 g', 'distance'),
  discipline('hammer_3000', 'Lançamento do martelo 3 kg', 'distance'),
  discipline('decathlon_m', 'Decatlo', 'points', null, { kind: 'combined' }),
];

type Measure = 'time' | 'distance' | 'height' | null;

function suggest(
  exercise: string,
  distance: string | null,
  resultMeasurement: Measure,
  disciplines: SuggestionDiscipline[] = catalogue,
) {
  const result = suggestDisciplines({ exercise, distance, resultMeasurement }, disciplines);
  const key = (item: SuggestionDiscipline) => item.code ?? item.name;
  return {
    candidates: result.candidates.map(key),
    preselected: result.preselected && key(result.preselected),
  };
}

const one = (code: string) => ({ candidates: [code], preselected: code });
const several = (...codes: string[]) => ({ candidates: codes, preselected: null });
const none = { candidates: [], preselected: null };

describe('suggestDisciplines: distances (M7-D21)', () => {
  it.each([
    ['Tiros', '100m', 'run_100'],
    ['Tiros', '100 m', 'run_100'],
    ['Tiros', '100 metros', 'run_100'],
    ['Tiros', '6x100m', 'run_100'],
    ['Tiros', '6 x 100 m', 'run_100'],
    ['Tiros', '3x6x400m', 'run_400'],
    ['Rodagem', '1.000', 'run_1000'],
    ['Rodagem', '1000', 'run_1000'],
    ['Rodagem', '1.000 m', 'run_1000'],
    ['Rodagem', '1km', 'run_1000'],
    ['Rodagem', '1 km', 'run_1000'],
    ['Rodagem', '1,5 km', 'run_1500'],
    ['Rodagem', '1.5km', 'run_1500'],
    ['Rodagem', '5 KM', 'run_5000'],
    ['Tiros', '100', 'run_100'],
    ['Tiros', '4x100', 'run_100'],
  ])('reads %s / %j as %s', (exercise, distance, code) => {
    expect(suggest(exercise, distance, 'time')).toEqual(one(code));
  });

  it('reads the exercise when the distance field has no distance', () => {
    expect(suggest('6x100m lançados', null, 'time')).toEqual(one('run_100'));
    expect(suggest('Tiro de 400 metros', '  ', 'time')).toEqual(one('run_400'));
  });

  it('reads the distance field before the exercise', () => {
    expect(suggest('Preparação para os 400m', '100m', 'time')).toEqual(one('run_100'));
  });

  it.each([
    ['Corrida leve', null],
    ['Corrida de 20 minutos', '20 min'],
    ['Tiro 100', null],
    ['Corrida', '1,5'],
    ['Corrida', '123 m'],
    ['6x', null],
  ])('suggests nothing for %s / %j', (exercise, distance) => {
    expect(suggest(exercise, distance, 'time')).toEqual(none);
  });

  it('lists several distances and pre-selects none', () => {
    expect(suggest('Pirâmide', '100 m + 400 m', 'time')).toEqual(several('run_100', 'run_400'));
    expect(suggest('Pirâmide', '100 m + 123 m', 'time')).toEqual(several('run_100'));
  });

  it('lists two disciplines of the same distance and pre-selects none', () => {
    const twice = [...catalogue, discipline(null, '100 m (pista de areia)', 'time', 100)];
    expect(suggest('Tiros', '100m', 'time', twice)).toEqual(
      several('run_100', '100 m (pista de areia)'),
    );
  });
});

describe('suggestDisciplines: hurdles', () => {
  it('lists every 80 m hurdle height and pre-selects none', () => {
    expect(suggest('barreiras 80m', null, 'time')).toEqual(
      several('hurdles_80_762', '80 m com barreiras (68 cm)'),
    );
  });

  it('pre-selects none even when a single height exists', () => {
    const single = catalogue.filter((item) => item.code !== null);
    expect(suggest('Barreira', '80 m', 'time', single)).toEqual(several('hurdles_80_762'));
  });

  it('lists both 100 m heights, never the flat 100 m', () => {
    expect(suggest('Passagem de barreiras', '4x100m', 'time')).toEqual(
      several('hurdles_100_762', 'hurdles_100_838'),
    );
  });

  it('does not hide a field event of an item that is not timed', () => {
    expect(suggest('Salto em altura sobre barreira', null, 'height')).toEqual(one('high_jump'));
  });

  it('suggests nothing without a distance', () => {
    expect(suggest('Educativo de barreiras', null, 'time')).toEqual(none);
  });
});

describe('suggestDisciplines: field events', () => {
  it.each([
    ['Salto em distância', 'distance', 'long_jump'],
    ['salto em distancia', 'distance', 'long_jump'],
    ['Salto triplo', 'distance', 'triple_jump'],
    ['Salto em altura', 'height', 'high_jump'],
    ['Salto com vara', 'height', 'pole_vault'],
    ['Lançamento do disco', 'distance', 'discus_1000'],
    ['Dardo', 'distance', 'javelin_600'],
    ['Martelo', 'distance', 'hammer_3000'],
  ] as const)('reads %s (%s) as %s', (exercise, measurement, code) => {
    expect(suggest(exercise, null, measurement)).toEqual(one(code));
  });

  it('lists every implement weight and pre-selects none', () => {
    expect(suggest('Arremesso de peso', null, 'distance')).toEqual(
      several('shot_3000', 'shot_4000'),
    );
  });

  it('finds a discipline management added, by its name', () => {
    const own = [discipline(null, 'Arremesso do peso 2 kg', 'distance')];
    expect(suggest('Peso', null, 'distance', own)).toEqual({
      candidates: ['Arremesso do peso 2 kg'],
      preselected: 'Arremesso do peso 2 kg',
    });
  });

  it('keeps a seeded discipline that management renamed', () => {
    const renamed = [discipline('long_jump', 'Distância (caixa)', 'distance')];
    expect(suggest('Salto em distância', null, 'distance', renamed)).toEqual(one('long_jump'));
  });

  it('matches whole words only', () => {
    expect(suggest('Discoteca', null, 'distance')).toEqual(none);
  });

  it('ignores the approach distance of a jump', () => {
    expect(suggest('Salto em distância', 'corrida de 30 m', 'distance')).toEqual(one('long_jump'));
  });
});

describe('suggestDisciplines: what is never suggested', () => {
  it('requires the discipline to measure what the item records', () => {
    expect(suggest('Salto em altura', null, 'distance')).toEqual(none);
    expect(suggest('Salto em distância', null, 'time')).toEqual(none);
    expect(suggest('Tiros', '100m', 'distance')).toEqual(none);
  });

  it('suggests nothing for an item that records no result', () => {
    expect(suggest('Tiros', '100m', null)).toEqual(none);
  });

  it('leaves out inactive, relay and combined disciplines', () => {
    const disciplines = [
      discipline('run_100', '100 m', 'time', 100, { active: false }),
      discipline('relay_4x100', 'Revezamento 4x100 m', 'time', 100, { kind: 'relay' }),
      discipline(null, 'Combinada 100 m', 'time', 100, { kind: 'combined' }),
      discipline('hurdles_80_762', '80 m c/ barreiras (76,2 cm)', 'time', null, { active: false }),
    ];
    expect(suggest('Revezamento', '4x100m', 'time', disciplines)).toEqual(none);
    expect(suggest('Barreiras', '80m', 'time', disciplines)).toEqual(none);
  });
});

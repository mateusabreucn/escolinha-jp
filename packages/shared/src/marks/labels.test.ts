import { describe, expect, it } from 'vitest';
import * as shared from '../index.js';

// The enum values are the ones of spec §6 S3: the database migration uses the same.
describe('marks enums and pt-BR labels', () => {
  it.each([
    [
      'RESULT_PHASES',
      shared.RESULT_PHASES,
      shared.resultPhaseLabels,
      {
        heat: 'Eliminatória',
        qualification: 'Qualificação',
        semifinal: 'Semifinal',
        semifinal_by_time: 'Semifinal por tempo',
        final: 'Final',
        final_by_time: 'Final por tempo',
        single: 'Prova única',
      },
    ],
    [
      'RESULT_STATUSES',
      shared.RESULT_STATUSES,
      shared.resultStatusLabels,
      {
        ok: 'Concluiu a prova',
        dns: 'Não iniciou',
        dnf: 'Não terminou',
        dq: 'Desclassificado',
        nm: 'Sem marca válida',
      },
    ],
    [
      'QUALIFICATION_KINDS',
      shared.QUALIFICATION_KINDS,
      shared.qualificationLabels,
      {
        by_place: 'Classificado por colocação (Q)',
        by_time: 'Classificado por tempo (q)',
        by_referee: 'Classificado pelo árbitro (qR)',
        by_jury: 'Classificado pelo júri (qJ)',
        by_draw: 'Classificado por sorteio (qD)',
      },
    ],
    [
      'TIMING_METHODS',
      shared.TIMING_METHODS,
      shared.timingMethodLabels,
      { electronic: 'Eletrônica', manual: 'Manual' },
    ],
    [
      'MARK_CONTEXTS',
      shared.MARK_CONTEXTS,
      shared.markContextLabels,
      { training: 'Treino', competition: 'Competição' },
    ],
    [
      'MARK_AUTHORS',
      shared.MARK_AUTHORS,
      shared.markAuthorLabels,
      { staff: 'Equipe', family: 'Atleta ou responsável' },
    ],
    [
      'TRAINING_MARK_REVIEW_ACTIONS',
      shared.TRAINING_MARK_REVIEW_ACTIONS,
      shared.trainingMarkReviewActionLabels,
      { exclude: 'Não contar nos recordes', correct: 'Corrigir marca' },
    ],
    [
      'COMPETITION_LEVELS',
      shared.COMPETITION_LEVELS,
      shared.competitionLevelLabels,
      {
        municipal: 'Municipal',
        regional: 'Regional',
        state: 'Estadual',
        national: 'Nacional',
        international: 'Internacional',
        school: 'Escolar',
      },
    ],
    [
      'MEDALS',
      shared.MEDALS,
      shared.medalLabels,
      { gold: 'Ouro', silver: 'Prata', bronze: 'Bronze' },
    ],
    [
      'ATTEMPT_OUTCOMES',
      shared.ATTEMPT_OUTCOMES,
      shared.attemptOutcomeLabels,
      { mark: 'Marca válida', foul: 'Nulo', pass: 'Passou' },
    ],
  ])('%s has one label per value', (_name, values, labels, expected) => {
    expect(labels).toEqual(expected);
    expect(values).toEqual(Object.keys(expected));
  });

  it('exports the rules, so the API and the panel apply one implementation', () => {
    for (const name of [
      'parseWind',
      'formatWind',
      'pickRecord',
      'pickFastest',
      'averageSpeedKmh',
      'formatSpeed',
      'medalOf',
      'suggestDisciplines',
      'resultStatusProblem',
      'personalMarkProblem',
    ] as const) {
      expect(typeof shared[name]).toBe('function');
    }
  });
});

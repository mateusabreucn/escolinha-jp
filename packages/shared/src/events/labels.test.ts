import { describe, expect, it } from 'vitest';
import * as shared from '../index.js';

// The enum values are the ones of spec §6 S2: the database migration uses the same.
describe('event enums and pt-BR labels', () => {
  it.each([
    [
      'EVENT_TYPES',
      shared.EVENT_TYPES,
      shared.eventTypeLabels,
      {
        external_competition: 'Competição',
        foundation_event: 'Evento da fundação',
        meeting: 'Reunião',
        uniform_delivery: 'Entrega de uniforme',
        social: 'Confraternização',
        other: 'Outro',
      },
    ],
    [
      'EVENT_ACCESS',
      shared.EVENT_ACCESS,
      shared.eventAccessLabels,
      { open: 'Aberto', exclusive: 'Exclusivo' },
    ],
    [
      'RSVPS',
      shared.RSVPS,
      shared.rsvpLabels,
      { pending: 'Sem resposta', yes: 'Vou', no: 'Não vou' },
    ],
    [
      'PARTICIPATION_ORIGINS',
      shared.PARTICIPATION_ORIGINS,
      shared.participationOriginLabels,
      { convoked: 'Convocação', joined: 'Inscrição pela família' },
    ],
    [
      'TRAVEL_AUTHORIZATION_STATUSES',
      shared.TRAVEL_AUTHORIZATION_STATUSES,
      shared.travelAuthorizationStatusLabels,
      {
        missing: 'Não enviada',
        pending: 'Aguardando análise',
        approved: 'Aprovado',
        resubmit_requested: 'Reenvio solicitado',
      },
    ],
    [
      'CBAT_WARNINGS',
      shared.CBAT_WARNINGS,
      shared.cbatWarningLabels,
      {
        cbat_number_missing: 'Sem número de registro CBAt',
        cbat_inscription_missing: 'Sem validade da inscrição CBAt',
        cbat_inscription_ends_before_event: 'Inscrição CBAt vence antes do fim do evento',
      },
    ],
    [
      'PARTICIPATION_WARNINGS',
      shared.PARTICIPATION_WARNINGS,
      shared.participationWarningLabels,
      { individual_disciplines_over_limit: 'Sub-14 e Sub-16: mais de 3 provas individuais' },
    ],
  ])('%s has one label per value', (_name, values, labels, expected) => {
    expect(labels).toEqual(expected);
    expect(values).toEqual(Object.keys(expected));
  });

  it('exports the rules, so the API and the panel apply one implementation', () => {
    for (const name of [
      'eventDays',
      'eventTooLong',
      'travelAuthorizationRequired',
      'rollCallExpected',
      'participationWarnings',
      'rsvpProblem',
      'joinProblem',
      'attendanceToggleOpen',
      'evaluateChecklist',
      'evaluateTravelAuthorization',
      'googleCalendarUrl',
      'eventProblem',
    ] as const) {
      expect(typeof shared[name]).toBe('function');
    }
    expect(shared.eventBodySchema).toBeDefined();
  });

  it('has no ICS builder: the feed is built by the API (DEV-252)', () => {
    expect(shared).not.toHaveProperty('buildEventsIcs');
  });
});

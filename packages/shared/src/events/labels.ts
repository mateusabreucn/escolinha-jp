/** Enum values mirror spec M7 §6 S2 (and the schema). Labels are the only Portuguese here. */
import { documentStatusLabels, type DocumentStatus } from '../athletes/labels.js';

export const EVENT_TYPES = [
  'external_competition',
  'foundation_event',
  'meeting',
  'uniform_delivery',
  'social',
  'other',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const EVENT_ACCESS = ['open', 'exclusive'] as const;
export type EventAccess = (typeof EVENT_ACCESS)[number];

export const RSVPS = ['pending', 'yes', 'no'] as const;
export type Rsvp = (typeof RSVPS)[number];

export const PARTICIPATION_ORIGINS = ['convoked', 'joined'] as const;
export type ParticipationOrigin = (typeof PARTICIPATION_ORIGINS)[number];

/** The latest version's status, or `missing` when none was sent (M7-D11). Derived, never stored. */
export const TRAVEL_AUTHORIZATION_STATUSES = [
  'missing',
  'pending',
  'approved',
  'resubmit_requested',
] as const;
export type TravelAuthorizationStatus = 'missing' | DocumentStatus;

/** CBAt registration warnings of the checklist: they never block (M7-D10). */
export const CBAT_WARNINGS = [
  'cbat_number_missing',
  'cbat_inscription_missing',
  'cbat_inscription_ends_before_event',
] as const;
export type CbatWarning = (typeof CBAT_WARNINGS)[number];

/** Warnings on a participation's disciplines: they never block (M7-D9). */
export const PARTICIPATION_WARNINGS = ['individual_disciplines_over_limit'] as const;
export type ParticipationWarning = (typeof PARTICIPATION_WARNINGS)[number];

export const eventTypeLabels: Record<EventType, string> = {
  external_competition: 'Competição',
  foundation_event: 'Evento da fundação',
  meeting: 'Reunião',
  uniform_delivery: 'Entrega de uniforme',
  social: 'Confraternização',
  other: 'Outro',
};

export const eventAccessLabels: Record<EventAccess, string> = {
  open: 'Aberto',
  exclusive: 'Exclusivo',
};

export const rsvpLabels: Record<Rsvp, string> = {
  pending: 'Sem resposta',
  yes: 'Vou',
  no: 'Não vou',
};

export const participationOriginLabels: Record<ParticipationOrigin, string> = {
  convoked: 'Convocação',
  joined: 'Inscrição pela família',
};

/** The same words as the digital folder (M7-D11). */
export const travelAuthorizationStatusLabels: Record<TravelAuthorizationStatus, string> = {
  missing: 'Não enviada',
  ...documentStatusLabels,
};

export const cbatWarningLabels: Record<CbatWarning, string> = {
  cbat_number_missing: 'Sem número de registro CBAt',
  cbat_inscription_missing: 'Sem validade da inscrição CBAt',
  cbat_inscription_ends_before_event: 'Inscrição CBAt vence antes do fim do evento',
};

export const participationWarningLabels: Record<ParticipationWarning, string> = {
  individual_disciplines_over_limit: 'Sub-14 e Sub-16: mais de 3 provas individuais',
};

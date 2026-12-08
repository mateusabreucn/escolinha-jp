import type { DocumentRequirement, DocumentStatus } from '../athletes/labels.js';
import {
  documentFolderStatus,
  documentTypeApplies,
  type DocumentFolderStatus,
  type DocumentVersionState,
} from '../documents/folder.js';
import { eventFirstDay, eventLastDay, eventStarted, type Instant } from './days.js';
import type { CbatWarning, EventType, Rsvp, TravelAuthorizationStatus } from './labels.js';
import { minorOnEventStart, travelAuthorizationRequired } from './participation.js';

export interface TravelAuthorizationState {
  required: boolean;
  status: TravelAuthorizationStatus;
  /** "Atrasada": required, nothing waiting or approved, and the event has started. */
  overdue: boolean;
}

/** The authorization of one participation (M7-D11). `latestStatus` is `null` when none was sent. */
export function evaluateTravelAuthorization(
  event: { requiresTravelAuthorization: boolean; startsAt: Instant },
  birthDate: string | null,
  rsvp: Rsvp,
  latestStatus: DocumentStatus | null,
  now: Date,
): TravelAuthorizationState {
  const required = travelAuthorizationRequired(event, birthDate, rsvp);
  const status = latestStatus ?? 'missing';
  const owed = status === 'missing' || status === 'resubmit_requested';
  return { required, status, overdue: required && owed && eventStarted(event, now) };
}

export interface ChecklistDocumentType {
  id: string;
  requirement: DocumentRequirement;
  active: boolean;
  minorsOnly: boolean;
}

export interface ChecklistInput<T extends ChecklistDocumentType = ChecklistDocumentType> {
  event: {
    type: EventType;
    startsAt: Instant;
    endsAt: Instant;
    requiresTravelAuthorization: boolean;
  };
  athlete: {
    /** Null counts as a minor (M4-D23). */
    birthDate: string | null;
    cbatNumber: string | null;
    cbatInscriptionValidUntil: string | null;
  };
  rsvp: Rsvp;
  /** Any document types; the ones the competition asks of this athlete are picked here. */
  documentTypes: readonly T[];
  /** The athlete's latest version per document type id. */
  documents: ReadonlyMap<string, DocumentVersionState>;
  authorizationStatus: DocumentStatus | null;
}

export interface Checklist<T extends ChecklistDocumentType = ChecklistDocumentType> {
  documents: { type: T; status: DocumentFolderStatus }[];
  authorization: TravelAuthorizationState;
  cbatWarnings: CbatWarning[];
  /** "Pronto". */
  ready: boolean;
}

/**
 * N01 Art. 13 asks for the inscription 72 h before the meet. Only its end date is stored, so every
 * end inside that window is already an end before the event's last day.
 */
function cbatWarnings(athlete: ChecklistInput['athlete'], lastDay: string): CbatWarning[] {
  const warnings: CbatWarning[] = [];
  if (!athlete.cbatNumber) warnings.push('cbat_number_missing');
  if (!athlete.cbatInscriptionValidUntil) warnings.push('cbat_inscription_missing');
  else if (athlete.cbatInscriptionValidUntil < lastDay) {
    warnings.push('cbat_inscription_ends_before_event');
  }
  return warnings;
}

/**
 * The competition checklist of one participation (M7-D10), or `null` for an event that is not a
 * competition. Documents and age are judged on the start date; CBAt warnings never block "Pronto".
 */
export function evaluateChecklist<T extends ChecklistDocumentType>(
  input: ChecklistInput<T>,
  now: Date,
): Checklist<T> | null {
  const { event, athlete, rsvp } = input;
  if (event.type !== 'external_competition') return null;

  const startDay = eventFirstDay(event);
  const minor = minorOnEventStart(event, athlete.birthDate);
  const documents = input.documentTypes
    .filter((type) => type.requirement === 'competition' && documentTypeApplies(type, minor))
    .map((type) => ({
      type,
      status: documentFolderStatus(input.documents.get(type.id) ?? null, startDay),
    }));
  const authorization = evaluateTravelAuthorization(
    event,
    athlete.birthDate,
    rsvp,
    input.authorizationStatus,
    now,
  );

  return {
    documents,
    authorization,
    cbatWarnings: cbatWarnings(athlete, eventLastDay(event)),
    ready:
      rsvp === 'yes' &&
      documents.every((document) => document.status === 'approved') &&
      (!authorization.required || authorization.status === 'approved'),
  };
}

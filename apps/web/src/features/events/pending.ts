import type { EventParticipantChecklistRow, EventParticipantListRow } from '@escolinha/api-client';

export type ParticipantRow = EventParticipantListRow | EventParticipantChecklistRow;

export const hasChecklist = (row: ParticipantRow): row is EventParticipantChecklistRow =>
  'travelAuthorization' in row;

/**
 * What "Só pendências" keeps. Who is not going owes nothing (M7-D10). On a competition it is who is
 * not "Pronto"; on other events, who has not answered or still owes the authorization; a coach,
 * whose rows carry neither, gets who has not answered.
 */
export function isPending(row: ParticipantRow): boolean {
  if (row.rsvp === 'no') return false;
  if (!hasChecklist(row)) return row.rsvp === 'pending';
  if (row.checklist) return !row.checklist.ready;
  const { required, status } = row.travelAuthorization;
  return row.rsvp === 'pending' || (required && status !== 'approved');
}

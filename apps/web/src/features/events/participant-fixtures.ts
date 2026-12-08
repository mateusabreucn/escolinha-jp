import type {
  EventParticipantChecklistRow,
  EventParticipantListRow,
  TravelAuthorizationSummary,
  TravelAuthorizationVersion,
} from '@escolinha/api-client';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  coachView,
  EVENT_ID,
  fullView,
  managementUser,
  mockCategories,
  mockEvent,
} from './test-fixtures';

export const ANA = 'a0000000-0000-4000-8000-000000000001';
export const BRUNO = 'a0000000-0000-4000-8000-000000000002';
export const CARLA = 'a0000000-0000-4000-8000-000000000003';
export const participationOf = (athleteId: string) => `b${athleteId.slice(1)}`;

const names: Record<string, string> = {
  [ANA]: 'Ana Lima',
  [BRUNO]: 'Bruno Souza',
  [CARLA]: 'Carla Dias',
};

export function listRow(
  athleteId: string = ANA,
  overrides: Partial<EventParticipantListRow> = {},
): EventParticipantListRow {
  return {
    participationId: participationOf(athleteId),
    athleteId,
    name: names[athleteId] ?? 'Atleta',
    category: { id: 'c0000000-0000-4000-8000-000000000014', name: 'Sub-14' },
    athleteStatus: 'active',
    sex: 'female',
    origin: 'convoked',
    rsvp: 'pending',
    rsvpAt: null,
    disciplines: [],
    warnings: [],
    ...overrides,
  };
}

export function checklistRow(
  athleteId: string = ANA,
  overrides: Partial<EventParticipantChecklistRow> = {},
): EventParticipantChecklistRow {
  return {
    ...listRow(athleteId),
    travelAuthorization: { required: true, status: 'missing', overdue: false },
    checklist: { documents: [], cbatWarnings: [], ready: false },
    ...overrides,
  };
}

export function version(
  overrides: Partial<TravelAuthorizationVersion> = {},
): TravelAuthorizationVersion {
  return {
    id: 'd0000000-0000-4000-8000-000000000002',
    participationId: participationOf(ANA),
    version: 2,
    status: 'pending',
    originalName: 'autorizacao.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1000,
    uploadedAt: '2026-12-08T14:30:00.000Z',
    uploadedBy: { name: 'Rita Lima' },
    reviewedAt: null,
    reviewedBy: null,
    reviewNote: null,
    ...overrides,
  };
}

export function summary(
  versions: TravelAuthorizationVersion[] = [version()],
): TravelAuthorizationSummary {
  return {
    participationId: participationOf(ANA),
    required: true,
    status: versions[0]?.status ?? 'missing',
    overdue: false,
    canUpload: false,
    versions,
  };
}

/** `GET /events/:id/participations` in the management view; the list is re-read on each call. */
export function mockChecklist(rows: () => EventParticipantChecklistRow[]) {
  const calls: string[] = [];
  server.use(
    http.get('*/api/events/:id/participations', ({ request }) => {
      calls.push(request.url);
      return HttpResponse.json({ view: 'checklist', participants: rows() });
    }),
  );
  return calls;
}

export function mockParticipantList(rows: () => EventParticipantListRow[]) {
  server.use(
    http.get('*/api/events/:id/participations', () =>
      HttpResponse.json({ view: 'list', participants: rows() }),
    ),
  );
}

/** Opens the "Participantes" tab as management, or as a coach when `coach` is set. */
export async function openParticipants(
  options: { coach?: boolean; event?: Parameters<typeof fullView>[0] } = {},
) {
  const event = options.coach ? { ...coachView(), ...options.event } : fullView(options.event);
  mockSession(options.coach ? coachUser : managementUser);
  mockCategories();
  mockEvent(event as Parameters<typeof mockEvent>[0]);
  const rendered = renderRoutes(`/eventos/${EVENT_ID}?aba=participantes`);
  await screen.findByRole('heading', { level: 1, name: event.title });
  return { ...rendered, user: userEvent.setup() };
}

export const card = (name: string) => screen.findByRole('listitem', { name });

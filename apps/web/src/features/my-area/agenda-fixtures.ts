import type {
  AthleteAgenda,
  EventFamilyView,
  EventNotices,
  EventOwnAthlete,
} from '@escolinha/api-client';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw-server';
import { MARIA_ID } from './test-fixtures';

export const EVENT_ID = 'e0000000-0000-4000-8000-000000000001';
export const OPEN_EVENT_ID = 'e0000000-0000-4000-8000-000000000002';
export const PARTICIPATION_ID = 'f0000000-0000-4000-8000-000000000001';

type AgendaEvent = AthleteAgenda['events'][number];
type NoticeEvent = EventNotices['athletes'][number]['actions'][number]['event'];

/** 04/12/2026, 08:00 to 12:00 in Rio Verde: two days after the fixed "today". */
const base: NoticeEvent = {
  id: EVENT_ID,
  title: 'Copa Goiás',
  type: 'external_competition',
  access: 'exclusive',
  startsAt: '2026-12-04T11:00:00.000Z',
  endsAt: '2026-12-04T15:00:00.000Z',
  location: 'Estádio Olímpico',
  city: 'Goiânia',
  state: 'GO',
  countsForAttendance: false,
  requiresTravelAuthorization: false,
  cancelledAt: null,
};

export function noticeEvent(overrides: Partial<NoticeEvent> = {}): NoticeEvent {
  return { ...base, ...overrides };
}

export function agendaEvent(overrides: Partial<AgendaEvent> = {}): AgendaEvent {
  return {
    ...base,
    participation: { id: PARTICIPATION_ID, origin: 'convoked', rsvp: 'pending' },
    canAnswer: true,
    canJoin: false,
    canUpload: false,
    authorization: null,
    isNew: false,
    ...overrides,
  };
}

export const openEvent = (overrides: Partial<AgendaEvent> = {}) =>
  agendaEvent({
    id: OPEN_EVENT_ID,
    title: 'Festival aberto',
    type: 'foundation_event',
    access: 'open',
    participation: null,
    canAnswer: false,
    canJoin: true,
    ...overrides,
  });

/** `GET /athletes/:id/events` answers with these events. Returns the URLs asked. */
export function mockAgenda(events: () => AgendaEvent[]) {
  const urls: URL[] = [];
  server.use(
    http.get('*/api/athletes/:id/events', ({ request, params }) => {
      const url = new URL(request.url);
      urls.push(url);
      return HttpResponse.json({
        athleteId: params.id,
        from: url.searchParams.get('from'),
        to: url.searchParams.get('to'),
        events: events(),
      });
    }),
  );
  return urls;
}

export function athleteNotices(
  overrides: Partial<EventNotices['athletes'][number]> = {},
): EventNotices['athletes'][number] {
  return {
    athleteId: MARIA_ID,
    name: 'Maria Souza',
    actions: [],
    unseen: [],
    today: [],
    ...overrides,
  };
}

export function mockNotices(athletes: () => EventNotices['athletes']) {
  server.use(
    http.get('*/api/me/event-notices', () =>
      HttpResponse.json({ athletes: athletes(), authorizationsToReview: null }),
    ),
  );
}

export function ownAthlete(overrides: Partial<EventOwnAthlete> = {}): EventOwnAthlete {
  return {
    athleteId: MARIA_ID,
    name: 'Maria Souza',
    participation: { id: PARTICIPATION_ID, origin: 'convoked', rsvp: 'pending' },
    canAnswer: true,
    canJoin: false,
    canUpload: false,
    ...overrides,
  };
}

export function familyView(overrides: Partial<EventFamilyView> = {}): EventFamilyView {
  return {
    ...base,
    view: 'family',
    cancelReason: null,
    description: 'Levar uniforme.',
    infoUrl: null,
    resultsUrl: null,
    level: null,
    organizerName: null,
    categoryIds: [],
    templateAvailable: false,
    athletes: [ownAthlete()],
    ...overrides,
  };
}

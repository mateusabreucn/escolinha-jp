import type {
  CurrentUser,
  EventCoachView,
  EventFullView,
  EventListItem,
} from '@escolinha/api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, vi } from 'vitest';
import { server } from '@/test/msw-server';

export const managementUser: CurrentUser = {
  id: 'user-management',
  personId: 'person-management',
  fullName: 'Marta Gestora',
  email: 'marta@example.com',
  roles: ['management'],
  derived: { athleteIds: [], guardianOfAthleteIds: [] },
};

export const familyUser: CurrentUser = {
  id: 'user-family',
  personId: 'person-family',
  fullName: 'Fábio Responsável',
  email: 'fabio@example.com',
  roles: [],
  derived: { athleteIds: [], guardianOfAthleteIds: ['athlete-1'] },
};

export const EVENT_ID = 'e0000000-0000-4000-8000-000000000001';
export const CATEGORY_14 = 'c0000000-0000-4000-8000-000000000014';
export const CATEGORY_16 = 'c0000000-0000-4000-8000-000000000016';

/** "Today" is 08/12/2026 in Rio Verde. Only `Date` is faked: timers stay real. */
export function useFixedToday() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T15:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}

export function listItem(overrides: Partial<EventListItem> = {}): EventListItem {
  return {
    id: EVENT_ID,
    title: 'Copa Goiás',
    type: 'external_competition',
    access: 'exclusive',
    // 10/12 08:00 to 12/12 18:00 in Rio Verde.
    startsAt: '2026-12-10T11:00:00.000Z',
    endsAt: '2026-12-12T21:00:00.000Z',
    location: 'Estádio Olímpico',
    city: 'Goiânia',
    state: 'GO',
    countsForAttendance: false,
    requiresTravelAuthorization: true,
    cancelledAt: null,
    participantCount: 12,
    authorizationsToReview: 0,
    ...overrides,
  };
}

const detail = {
  id: EVENT_ID,
  title: 'Copa Goiás',
  type: 'external_competition' as const,
  access: 'exclusive' as const,
  startsAt: '2026-12-10T11:00:00.000Z',
  endsAt: '2026-12-12T21:00:00.000Z',
  location: 'Estádio Olímpico',
  city: 'Goiânia',
  state: 'GO',
  countsForAttendance: false,
  requiresTravelAuthorization: true,
  cancelledAt: null,
  cancelReason: null,
  description: 'Levar uniforme.\nSaída às 6h.',
  infoUrl: 'https://example.org/copa',
  resultsUrl: null,
  level: 'state' as const,
  organizerName: 'Federação Goiana',
  categoryIds: [CATEGORY_14],
  templateAvailable: true,
  showOnWebsite: false,
  participantCount: 12,
};

export function fullView(overrides: Partial<EventFullView> = {}): EventFullView {
  return {
    ...detail,
    view: 'full',
    athletes: [],
    ownTemplate: null,
    hasApprovedAuthorizations: false,
    createdAt: '2026-12-01T12:00:00.000Z',
    updatedAt: '2026-12-01T12:00:00.000Z',
    canEdit: true,
    canCancel: true,
    canDelete: false,
    canChangeAttendance: true,
    ...overrides,
  };
}

export function coachView(overrides: Partial<EventCoachView> = {}): EventCoachView {
  return { ...detail, view: 'coach', athletes: [], ...overrides };
}

export function mockList(events: EventListItem[]) {
  const urls: URL[] = [];
  server.use(
    http.get('*/api/events', ({ request }) => {
      urls.push(new URL(request.url));
      return HttpResponse.json(events);
    }),
  );
  return urls;
}

export function mockEvent(event: EventFullView | EventCoachView) {
  server.use(http.get('*/api/events/:id', () => HttpResponse.json(event)));
}

export function mockCategories() {
  const category = (id: string, name: string, minAge: number) => ({
    id,
    name,
    minAge,
    maxAge: minAge + 1,
    sortOrder: minAge,
    active: true,
  });
  server.use(
    http.get('*/api/catalogs/categories', () =>
      HttpResponse.json([category(CATEGORY_14, 'Sub-14', 12), category(CATEGORY_16, 'Sub-16', 14)]),
    ),
  );
}

/** Records the JSON bodies of a write and answers with `response`. */
export function mockWrite(
  method: 'post' | 'patch' | 'delete',
  path: string,
  response: () => Response,
) {
  const bodies: unknown[] = [];
  server.use(
    http[method](path, async ({ request }) => {
      const text = await request.text();
      bodies.push(text === '' ? null : JSON.parse(text));
      return response();
    }),
  );
  return bodies;
}

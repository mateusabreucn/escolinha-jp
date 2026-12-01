import type { ActingFor, CurrentUserWithContexts } from '@escolinha/api-client';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw-server';
import { profile } from '@/features/athletes/test-fixtures';

export const MARIA_ID = '7d1f0c52-3b8e-4f1a-9a64-0e5c2b7d9a10';
export const PEDRO_ID = '8e2a1d63-4c9f-4a2b-8b75-1f6d3c8e0b21';

export const maria: ActingFor = { athleteId: MARIA_ID, fullName: 'Maria Souza', relation: 'self' };
export const pedro: ActingFor = {
  athleteId: PEDRO_ID,
  fullName: 'Pedro Souza Lima',
  relation: 'guardian',
};

/** A user with no stored role: all their access is derived. */
export function derivedUser(actingFor: ActingFor[]): CurrentUserWithContexts {
  return {
    id: 'user-family',
    personId: 'person-family',
    fullName: 'Joana Souza',
    email: 'joana@example.com',
    roles: [],
    derived: {
      athleteIds: actingFor.filter((e) => e.relation === 'self').map((e) => e.athleteId),
      guardianOfAthleteIds: actingFor
        .filter((e) => e.relation === 'guardian')
        .map((e) => e.athleteId),
    },
    derivedRoles: actingFor.length > 0 ? ['guardian'] : [],
    actingFor,
    coachId: null,
    coachedAthleteCount: 0,
  };
}

export function staffUser(actingFor: ActingFor[] = []): CurrentUserWithContexts {
  return { ...derivedUser(actingFor), id: 'user-staff', roles: ['management'] };
}

/** `GET /athletes/:id` answers with a profile named after the entry that has that id. */
export function mockAthletes(entries: ActingFor[]) {
  server.use(
    http.get('*/api/athletes/:id', ({ params }) => {
      const entry = entries.find((e) => e.athleteId === params.id);
      return entry
        ? HttpResponse.json(profile({ id: entry.athleteId, fullName: entry.fullName }))
        : HttpResponse.json({ error: { code: 'not_found', message: 'x' } }, { status: 404 });
    }),
  );
}

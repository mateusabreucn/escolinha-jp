import type { CurrentUser } from '@escolinha/api-client';
import { http, HttpResponse } from 'msw';
import { server } from './msw-server';

const derived = { athleteIds: [], guardianOfAthleteIds: [] };

export const adminUser: CurrentUser = {
  id: 'user-admin',
  personId: 'person-admin',
  fullName: 'Ana Administradora',
  email: 'ana@example.com',
  roles: ['admin'],
  derived,
};

export const coachUser: CurrentUser = {
  id: 'user-coach',
  personId: 'person-coach',
  fullName: 'Caio Treinador',
  email: 'caio@example.com',
  roles: ['coach'],
  derived,
};

export function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

/** `GET /api/auth/me` answers with this user. */
export function mockSession(user: CurrentUser) {
  server.use(http.get('*/api/auth/me', () => HttpResponse.json(user)));
}

/** `GET /api/auth/me` answers 401, as the API does without a session cookie. */
export function mockNoSession() {
  server.use(
    http.get('*/api/auth/me', () =>
      HttpResponse.json(errorBody('unauthorized', 'Entre para continuar.'), { status: 401 }),
    ),
  );
}

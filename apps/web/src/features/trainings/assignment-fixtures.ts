import type {
  Assignment,
  AssignmentDetail,
  AssignmentWeek,
  CatalogLocation,
  CurrentUser,
} from '@escolinha/api-client';
import { isoWeekRange } from '@escolinha/shared';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, vi } from 'vitest';
import { recordOf, type Recorded } from '@/features/groups/test-fixtures';
import { errorBody } from '@/test/api-mocks';
import { assignmentNews } from '@/test/news-mocks';
import { server } from '@/test/msw-server';
import { TRAINING_ID, ownerUser } from './test-fixtures';

/** Today in the assignment tests: a Wednesday of ISO week 2026-W49 (30/11 to 06/12). */
export const TODAY = '2026-12-02';
export const WEEK = '2026-W49';

export const ASSIGNMENT_ID = 'b1c2d3e4-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
export const OTHER_ASSIGNMENT_ID = 'c2d3e4f5-2b3c-4d4e-9f50-6b7c8d9e0f1a';
export const NEW_ASSIGNMENT_ID = 'd3e4f5a6-3c4d-4e5f-8061-7c8d9e0f1a2b';

export const TRACK = { id: 'location-track', name: 'Pista da Prefeitura' };
export const GYM = { id: 'location-gym', name: 'Ginásio' };

export const locations: CatalogLocation[] = [
  { ...TRACK, address: 'Rua das Flores, 100', active: true },
  { ...GYM, address: null, active: true },
];

/**
 * Freezes `Date` at midday of `TODAY` in Rio Verde for the tests of the file (timers stay real, so
 * `findBy…` and user events keep working).
 */
export function useFixedWeek() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T15:00:00.000Z`));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}

export type GroupTarget = Extract<Assignment['target'], { kind: 'group' }>;
export type AthleteTarget = Extract<Assignment['target'], { kind: 'athlete' }>;

/** The Sub-14 group as an assignment carries it: `coachUser` leads it. */
export const sub14Target: GroupTarget = {
  kind: 'group',
  group: {
    id: 'g-sub14',
    name: 'Sub-14 manhã',
    color: '#004fa6',
    active: true,
    coaches: [{ userId: ownerUser.id, role: 'lead' }],
  },
};

export const anaTarget: AthleteTarget = {
  kind: 'athlete',
  athlete: { id: 'athlete-ana', fullName: 'Ana Lima' },
};

export function assignment(overrides: Partial<Assignment> = {}): Assignment {
  return {
    id: ASSIGNMENT_ID,
    training: { id: TRAINING_ID, title: 'Velocidade e saída', mode: 'prescribed' },
    target: sub14Target,
    date: TODAY,
    startTime: '19:00',
    endTime: '20:30',
    location: TRACK,
    createdBy: ownerUser.id,
    createdAt: '2026-12-01T12:00:00.000Z',
    ...overrides,
  };
}

type WeekAssignment = AssignmentWeek['assignments'][number];

// DEV-162 adds `unreadComments` to the week, DEV-190 the roll call summary: spread from here.
const weekCounts = { reachedCount: 12, answeredCount: 8, unreadComments: 0, attendance: null };

/**
 * One assignment of the week, and `weekPayload` below: the only places the tests build the week
 * response, so a field the contract gains is added once.
 */
export function weekAssignment(overrides: Partial<WeekAssignment> = {}): WeekAssignment {
  return { ...assignment(), ...weekCounts, ...overrides };
}

export function weekPayload(assignments: WeekAssignment[], week = WEEK): AssignmentWeek {
  return { week, ...isoWeekRange(week), assignments };
}

export type Reached = AssignmentDetail['reached'][number];

export const reachedAna: Reached = {
  athleteId: 'athlete-ana',
  fullName: 'Ana Lima',
  status: 'active',
  answered: false,
};
export const reachedBruno: Reached = {
  athleteId: 'athlete-bruno',
  fullName: 'Bruno Souza',
  status: 'on_leave',
  answered: true,
};

export function detail(overrides: Partial<AssignmentDetail> = {}): AssignmentDetail {
  const reached = overrides.reached ?? [reachedAna, reachedBruno];
  return {
    ...assignment(),
    reached,
    exclusions: [],
    hasFeedback: reached.some((athlete) => athlete.answered),
    // The API's flags for the default caller, the creator (DEV-184).
    canUpdate: true,
    canDelete: true,
    ...overrides,
  };
}

export const managementCoach: CurrentUser = {
  ...ownerUser,
  id: 'user-management-coach',
  roles: ['management', 'coach'],
};

/** `GET /api/catalogs/locations`; records every request. */
export function mockLocations(rows: CatalogLocation[] = locations) {
  const calls: Recorded[] = [];
  server.use(
    http.get('*/api/catalogs/locations', async ({ request }) => {
      calls.push(await recordOf(request));
      return HttpResponse.json(rows);
    }),
  );
  return calls;
}

/** `GET /api/assignments/week` answers with `answer(url)`; records every request. */
export function mockWeek(answer: (url: URL) => AssignmentWeek = () => weekPayload([])) {
  const calls: Recorded[] = [];
  server.use(
    http.get('*/api/assignments/week', async ({ request }) => {
      calls.push(await recordOf(request));
      return HttpResponse.json(answer(new URL(request.url)));
    }),
    // The badge on "Minha semana" counts the same comments, from the news route.
    http.get('*/api/assignments/news', () => {
      const { assignments } = answer(new URL(`http://localhost/api/assignments/week?week=${WEEK}`));
      const unreadComments = assignments.reduce((sum, item) => sum + item.unreadComments, 0);
      return HttpResponse.json(
        assignmentNews({
          unreadComments,
          total: unreadComments,
          firstNewsWeek: unreadComments > 0 ? WEEK : null,
        }),
      );
    }),
  );
  return calls;
}

/** `GET /api/assignments/:id` answers with the current value of `box.detail`, 404 for others. */
export function mockAssignment(initial: AssignmentDetail = detail()) {
  const box = { detail: initial };
  server.use(
    http.get('*/api/assignments/:id', ({ params }) =>
      params.id === box.detail.id
        ? HttpResponse.json(box.detail)
        : HttpResponse.json(errorBody('assignment_not_found', 'Atribuição não encontrada.'), {
            status: 404,
          }),
    ),
  );
  return box;
}

/** `GET /api/trainings/:id/assignments` answers with the current value of `box.assignments`. */
export function mockTrainingAssignments(initial: Assignment[] = []) {
  const box = { assignments: initial };
  server.use(http.get('*/api/trainings/:id/assignments', () => HttpResponse.json(box.assignments)));
  return box;
}

/** Holds a response back until the test releases it. */
export function deferred() {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release: () => release() };
}

/**
 * A write endpoint under `/api` that answers as given and records its requests. `onSuccess` lets
 * a test change what the next reads answer, as the API would; `hold` delays the answer.
 */
export function mockWrite(
  method: 'post' | 'patch' | 'delete',
  path: string,
  response: {
    status: number;
    body?: unknown;
    code?: string;
    message?: string;
    onSuccess?: () => void;
    hold?: Promise<void>;
  },
) {
  const calls: Recorded[] = [];
  server.use(
    http[method](`*/api${path}`, async ({ request }) => {
      calls.push(await recordOf(request));
      await response.hold;
      if (response.code) {
        return HttpResponse.json(errorBody(response.code, response.message ?? ''), {
          status: response.status,
        });
      }
      response.onSuccess?.();
      return response.status === 204
        ? new HttpResponse(null, { status: 204 })
        : HttpResponse.json(response.body ?? null, { status: response.status });
    }),
  );
  return calls;
}

import type {
  CatalogDiscipline,
  CurrentUser,
  Training,
  TrainingBlock,
  TrainingItem,
  TrainingSummary,
} from '@escolinha/api-client';
import { http, HttpResponse } from 'msw';
import { coachUser } from '@/test/api-mocks';
import { server } from '@/test/msw-server';

export const TRAINING_ID = '8b1f3c52-3b8e-4f1a-9a64-0e5c2b7d9a10';
export const OTHER_TRAINING_ID = '9c2a4d63-4c9f-4a2b-8b75-1f6d3c8e0b21';
export const COPY_ID = 'a3b4c5d6-5d0a-4b3c-9c86-2a7e4d9f1c32';

const none = { athleteIds: [], guardianOfAthleteIds: [] };

/** The signed-in coach of the tests: owns `training()` by default. */
export const ownerUser: CurrentUser = coachUser;

export const otherCoachUser: CurrentUser = {
  id: 'user-other-coach',
  personId: 'person-other-coach',
  fullName: 'Rita Treinadora',
  email: 'rita@example.com',
  roles: ['coach'],
  derived: none,
};

export const managementOnlyUser: CurrentUser = {
  id: 'user-management',
  personId: 'person-management',
  fullName: 'Mara Gestora',
  email: 'mara@example.com',
  roles: ['management'],
  derived: none,
};

export const managementCoachUser: CurrentUser = {
  ...managementOnlyUser,
  id: 'user-management-coach',
  roles: ['management', 'coach'],
};

export function item(overrides: Partial<TrainingItem> = {}): TrainingItem {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    position: 1,
    exercise: 'Corrida leve',
    sets: null,
    reps: null,
    distance: null,
    target: null,
    rest: null,
    notes: null,
    recordsResult: false,
    resultMeasurement: null,
    disciplineId: null,
    ...overrides,
  };
}

export function block(overrides: Partial<TrainingBlock> = {}): TrainingBlock {
  return {
    id: '10000000-0000-4000-8000-000000000001',
    kind: 'warmup',
    position: 1,
    items: [item()],
    ...overrides,
  };
}

export function training(overrides: Partial<Training> = {}): Training {
  return {
    id: TRAINING_ID,
    title: 'Velocidade e saída',
    goal: 'Melhorar a saída dos blocos',
    notes: 'Levar cones',
    mode: 'prescribed',
    owner: { userId: ownerUser.id, name: ownerUser.fullName },
    sourceTrainingId: null,
    inUse: false,
    locked: false,
    pdf: null,
    blocks: [
      block({
        items: [
          item({ id: '00000000-0000-4000-8000-000000000001', exercise: 'Corrida leve' }),
          item({
            id: '00000000-0000-4000-8000-000000000002',
            position: 2,
            exercise: 'Alongamento',
          }),
        ],
      }),
      block({
        id: '10000000-0000-4000-8000-000000000002',
        kind: 'main',
        position: 2,
        items: [
          item({
            id: '00000000-0000-4000-8000-000000000003',
            exercise: 'Tiros de 60 m',
            sets: 6,
            reps: '1',
            distance: '60 m',
            target: 'Ritmo forte',
            rest: '2 min',
            notes: 'Saída agachada',
            recordsResult: true,
            resultMeasurement: 'time',
          }),
        ],
      }),
    ],
    createdAt: '2026-12-01T12:00:00.000Z',
    updatedAt: '2026-12-01T12:00:00.000Z',
    ...overrides,
  };
}

export function summary(overrides: Partial<TrainingSummary> = {}): TrainingSummary {
  return {
    id: TRAINING_ID,
    title: 'Velocidade e saída',
    goal: 'Melhorar a saída dos blocos',
    mode: 'prescribed',
    owner: { userId: ownerUser.id, name: ownerUser.fullName },
    inUse: false,
    hasPdf: false,
    updatedAt: '2026-12-01T12:00:00.000Z',
    ...overrides,
  };
}

export function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

/** `GET /api/trainings` answers with `answer(url)`; every request URL is recorded. */
export function mockLibrary(answer: (url: URL) => TrainingSummary[] = () => []) {
  const urls: URL[] = [];
  server.use(
    http.get('*/api/trainings', ({ request }) => {
      const url = new URL(request.url);
      urls.push(url);
      return HttpResponse.json(answer(url));
    }),
  );
  return urls;
}

/**
 * `GET /api/trainings/:id` answers with the current value of `box.training`, and its scheduled
 * dates (which the training page lists) with none.
 */
export function mockTraining(initial: Training = training()) {
  const box = { training: initial };
  server.use(
    http.get('*/api/trainings/:id/assignments', () => HttpResponse.json([])),
    http.get('*/api/trainings/:id', ({ params }) =>
      params.id === box.training.id
        ? HttpResponse.json(box.training)
        : HttpResponse.json(errorBody('training_not_found', 'Treino não encontrado.'), {
            status: 404,
          }),
    ),
  );
  return box;
}

export function discipline(overrides: Partial<CatalogDiscipline> = {}): CatalogDiscipline {
  return {
    id: '20000000-0000-4000-8000-000000000001',
    modalityId: '21000000-0000-4000-8000-000000000001',
    code: null,
    name: '100 m rasos',
    measurement: 'time',
    better: 'lower',
    kind: 'individual',
    distanceM: 100,
    windMeasured: true,
    official: true,
    active: true,
    ...overrides,
  };
}

/**
 * `GET /api/catalogs/disciplines` as the API answers it: the inactive ones only with
 * `includeInactive`. Every request URL is recorded.
 */
export function mockDisciplines(list: CatalogDiscipline[] = [discipline()]) {
  const urls: URL[] = [];
  server.use(
    http.get('*/api/catalogs/disciplines', ({ request }) => {
      const url = new URL(request.url);
      urls.push(url);
      const all = url.searchParams.get('includeInactive') === 'true';
      return HttpResponse.json(list.filter((row) => all || row.active));
    }),
  );
  return urls;
}

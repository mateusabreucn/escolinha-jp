import type {
  AthletePickerItem,
  CatalogCategory,
  CatalogModality,
  CatalogTechnicalLevel,
  Coach,
  CurrentUser,
  Group,
  GroupCoach,
  GroupMember,
} from '@escolinha/api-client';
import { http, HttpResponse } from 'msw';
import { errorBody } from '@/test/api-mocks';
import { server } from '@/test/msw-server';

const none = { athleteIds: [], guardianOfAthleteIds: [] };

export const managementUser: CurrentUser = {
  id: 'user-management',
  personId: 'person-management',
  fullName: 'Mara Gestora',
  email: 'mara@example.com',
  roles: ['management'],
  derived: none,
};

/** A coach who is on no group in these fixtures. */
export const outsiderCoachUser: CurrentUser = {
  id: 'user-outsider',
  personId: 'person-outsider',
  fullName: 'Otávio Treinador',
  email: 'otavio@example.com',
  roles: ['coach'],
  derived: none,
};

export const athleteOnlyUser: CurrentUser = {
  id: 'user-athlete',
  personId: 'person-athlete',
  fullName: 'Maria Souza',
  email: 'maria@example.com',
  roles: [],
  derived: { athleteIds: ['athlete-maria'], guardianOfAthleteIds: [] },
};

export const LEVEL = { beginner: 'level-beginner', advanced: 'level-advanced' };
export const CATEGORY = { sub14: 'category-sub14', sub16: 'category-sub16' };
export const MODALITY = { running: 'modality-running', jump: 'modality-jump' };

export const levels: CatalogTechnicalLevel[] = [
  { id: LEVEL.beginner, name: 'Iniciante', position: 1, active: true },
  { id: LEVEL.advanced, name: 'Avançado', position: 2, active: true },
];
export const categories: CatalogCategory[] = [
  { id: CATEGORY.sub14, name: 'Sub-14', ageMin: 12, ageMax: 13, position: 1, active: true },
  { id: CATEGORY.sub16, name: 'Sub-16', ageMin: 14, ageMax: 15, position: 2, active: true },
];
export const modalities: CatalogModality[] = [
  { id: MODALITY.running, name: 'Corridas', parentId: null, active: true },
  { id: MODALITY.jump, name: 'Saltos', parentId: null, active: true },
];

/** The coach profile of the `coachUser` in `@/test/api-mocks`, lead of the Sub-14 group. */
export const caioLead: GroupCoach = {
  coachId: 'coach-caio',
  userId: 'user-coach',
  name: 'Caio Treinador',
  role: 'lead',
  active: true,
};
export const bia: GroupCoach = {
  coachId: 'coach-bia',
  userId: 'user-bia',
  name: 'Bia Auxiliar',
  role: 'assistant',
  active: true,
};
/** Lost the coach role: the API still lists them, flagged `active: false`. */
export const exCoach: GroupCoach = {
  coachId: 'coach-davi',
  userId: 'user-davi',
  name: 'Davi Ex-treinador',
  role: 'assistant',
  active: false,
};

export const allCoaches: Coach[] = [
  { id: 'coach-caio', name: 'Caio Treinador' },
  { id: 'coach-bia', name: 'Bia Auxiliar' },
  { id: 'coach-eva', name: 'Eva Velocista' },
];

export function group(overrides: Partial<Group> & Pick<Group, 'id' | 'name'>): Group {
  return {
    active: true,
    color: '#004fa6',
    coaches: [caioLead],
    createdAt: '2026-11-01T12:00:00.000Z',
    memberCount: 2,
    modalities: [{ id: MODALITY.running, name: 'Corridas' }],
    recommendedCategory: { id: CATEGORY.sub14, name: 'Sub-14' },
    recommendedLevel: { id: LEVEL.beginner, name: 'Iniciante' },
    ...overrides,
  };
}

export const sub14 = group({ id: 'g-sub14', name: 'Sub-14 manhã', coaches: [caioLead, bia] });
/** A group the signed-in `coachUser` does not coach. */
export const sub16 = group({
  id: 'g-sub16',
  name: 'Sub-16 tarde',
  color: '#ffcc00',
  coaches: [bia],
  memberCount: 5,
  recommendedCategory: { id: CATEGORY.sub16, name: 'Sub-16' },
  recommendedLevel: null,
  modalities: [],
});
/** `coachUser` assists here: manages it, but cannot deactivate it. */
export const assisted = group({
  id: 'g-assisted',
  name: 'Saltos',
  coaches: [bia, { ...caioLead, role: 'assistant' }],
});
export const retired = group({
  id: 'g-retired',
  name: 'Grupo antigo',
  active: false,
  color: null,
  coaches: [caioLead],
  memberCount: 3,
});

export function member(
  overrides: Partial<GroupMember> & Pick<GroupMember, 'athleteId' | 'fullName'>,
): GroupMember {
  return {
    category: { id: CATEGORY.sub14, name: 'Sub-14' },
    joinedAt: '2026-10-05',
    leftAt: null,
    status: 'active',
    technicalLevel: { id: LEVEL.beginner, name: 'Iniciante' },
    ...overrides,
  };
}

export const ana = member({ athleteId: 'athlete-ana', fullName: 'Ana Lima' });
export const bruno = member({
  athleteId: 'athlete-bruno',
  fullName: 'Bruno Souza',
  joinedAt: '2026-11-20',
  status: 'on_leave',
});
/** A closed stay: only the history lists it. */
export const carla = member({
  athleteId: 'athlete-carla',
  fullName: 'Carla Dias',
  joinedAt: '2026-08-01',
  leftAt: '2026-09-15',
});

export function pickerItem(id: string, fullName: string): AthletePickerItem {
  return {
    id,
    fullName,
    category: { id: CATEGORY.sub14, name: 'Sub-14' },
    technicalLevel: { id: LEVEL.beginner, name: 'Iniciante' },
    modalities: [{ id: MODALITY.running, name: 'Corridas' }],
  };
}

export interface Recorded {
  method: string;
  url: URL;
  body: unknown;
}

export async function recordOf(request: Request): Promise<Recorded> {
  const text = await request.clone().text();
  return {
    method: request.method,
    url: new URL(request.url),
    body: text ? (JSON.parse(text) as unknown) : null,
  };
}

/** `GET /groups` answers with `groups`; records every request. */
export function mockGroupList(groups: Group[]) {
  const calls: Recorded[] = [];
  server.use(
    http.get('*/api/groups', async ({ request }) => {
      calls.push(await recordOf(request));
      return HttpResponse.json(groups);
    }),
  );
  return calls;
}

/** `GET /groups/:id` answers with `current`. */
export function mockGroup(current: Group) {
  server.use(http.get(`*/api/groups/${current.id}`, () => HttpResponse.json(current)));
}

/** The catalogs the hints and the picker filters offer. */
export function mockCatalogs() {
  server.use(
    http.get('*/api/catalogs/technical-levels', () => HttpResponse.json(levels)),
    http.get('*/api/catalogs/categories', () => HttpResponse.json(categories)),
    http.get('*/api/catalogs/modalities', () => HttpResponse.json(modalities)),
  );
}

/**
 * `GET /groups/:id/members`: the open stays today, or every stay with `?history=true`.
 * Records every request.
 */
export function mockMembers(groupId: string, today: GroupMember[], history = today) {
  const calls: Recorded[] = [];
  server.use(
    http.get(`*/api/groups/${groupId}/members`, async ({ request }) => {
      calls.push(await recordOf(request));
      const wantsHistory = new URL(request.url).searchParams.get('history') === 'true';
      return HttpResponse.json({ members: wantsHistory ? history : today });
    }),
  );
  return calls;
}

/** `GET /athletes/picker` answers with `athletes`; records every request. */
export function mockPicker(athletes: AthletePickerItem[]) {
  const calls: Recorded[] = [];
  server.use(
    http.get('*/api/athletes/picker', async ({ request }) => {
      calls.push(await recordOf(request));
      return HttpResponse.json({ athletes, page: 1, pageSize: 20, total: athletes.length });
    }),
  );
  return calls;
}

/** `GET /coaches`. */
export function mockCoaches(coaches: Coach[] = allCoaches) {
  server.use(http.get('*/api/coaches', () => HttpResponse.json(coaches)));
}

/** `GET /groups/:id/suggestions`. */
export function mockSuggestions(groupId: string, athletes: { id: string; name: string }[]) {
  server.use(
    http.get(`*/api/groups/${groupId}/suggestions`, () =>
      HttpResponse.json({
        athletes: athletes.map(({ id, name }) => ({
          athleteId: id,
          fullName: name,
          category: { id: CATEGORY.sub14, name: 'Sub-14' },
          technicalLevel: { id: LEVEL.beginner, name: 'Iniciante' },
        })),
      }),
    ),
  );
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
 * A write endpoint under `/api/groups/...` that answers as given and records its requests. `hold`
 * delays the answer; `onSuccess` lets a test change what the next reads answer, as the API would.
 */
export function mockGroupWrite(
  method: 'post' | 'patch' | 'put',
  path: string,
  response: {
    status: number;
    code?: string;
    message?: string;
    body?: unknown;
    hold?: Promise<void>;
    onSuccess?: () => void;
  },
) {
  const calls: Recorded[] = [];
  server.use(
    http[method](`*/api/groups${path}`, async ({ request }) => {
      calls.push(await recordOf(request));
      await response.hold;
      if (response.code) {
        return HttpResponse.json(errorBody(response.code, response.message ?? ''), {
          status: response.status,
        });
      }
      response.onSuccess?.();
      return HttpResponse.json(response.body ?? null, { status: response.status });
    }),
  );
  return calls;
}

import { http, HttpResponse } from 'msw';
import { errorBody } from '@/test/api-mocks';
import { server } from '@/test/msw-server';

export interface Recorded {
  method: string;
  url: URL;
  body: unknown;
}

async function recordOf(request: Request): Promise<Recorded> {
  const text = await request.clone().text();
  return {
    method: request.method,
    url: new URL(request.url),
    body: text ? (JSON.parse(text) as unknown) : null,
  };
}

/** Answers `GET /catalogs/<path>` with `rows` (read at each request) and records the requests. */
export function mockCatalog(path: string, rows: () => unknown[]) {
  const calls: Recorded[] = [];
  server.use(
    http.get(`*/api/catalogs/${path}`, async ({ request }) => {
      calls.push(await recordOf(request));
      return HttpResponse.json(rows());
    }),
  );
  return calls;
}

type Answer =
  | { status: number; body: Record<string, unknown> }
  | { status: number; code: string; message: string; extra?: Record<string, unknown> };

/** Answers one write endpoint, per call, and records every request. */
export function mockWrite(
  method: 'post' | 'patch',
  path: string,
  answer: Answer | ((call: Recorded, index: number) => Answer),
) {
  const calls: Recorded[] = [];
  server.use(
    http[method](`*/api/catalogs/${path}`, async ({ request }) => {
      const call = await recordOf(request);
      calls.push(call);
      const given = typeof answer === 'function' ? answer(call, calls.length - 1) : answer;
      if ('code' in given) {
        const { error } = errorBody(given.code, given.message);
        return HttpResponse.json({ error: { ...error, ...given.extra } }, { status: given.status });
      }
      return HttpResponse.json(given.body, { status: given.status });
    }),
  );
  return calls;
}

export const ID = {
  a: '11111111-1111-4111-8111-111111111111',
  b: '22222222-2222-4222-8222-222222222222',
  c: '33333333-3333-4333-8333-333333333333',
  d: '44444444-4444-4444-8444-444444444444',
  e: '55555555-5555-4555-8555-555555555555',
};

export function category(
  id: string,
  name: string,
  ageMin: number | null,
  ageMax: number | null,
  position: number,
  active = true,
) {
  return { id, name, ageMin, ageMax, position, active };
}

export function level(id: string, name: string, position: number, active = true) {
  return { id, name, position, active };
}

export function modality(id: string, name: string, parentId: string | null, active = true) {
  return { id, name, parentId, active };
}

export function discipline(
  id: string,
  modalityId: string,
  name: string,
  measurement: 'time' | 'distance' | 'height' | 'points',
  better: 'lower' | 'higher',
  active = true,
  extra: Partial<{
    code: string | null;
    kind: 'individual' | 'relay' | 'combined';
    distanceM: number | null;
    windMeasured: boolean;
    official: boolean;
  }> = {},
) {
  return {
    id,
    modalityId,
    name,
    measurement,
    better,
    active,
    code: null,
    kind: 'individual' as const,
    distanceM: null,
    windMeasured: false,
    official: false,
    ...extra,
  };
}

export function documentType(
  id: string,
  name: string,
  requirement: 'enrollment' | 'competition' | 'optional',
  minorsOnly: boolean,
  validityMonths: number | null,
  active = true,
) {
  return { id, name, code: null, requirement, minorsOnly, validityMonths, active };
}

export function location(id: string, name: string, address: string | null, active = true) {
  return { id, name, address, active };
}

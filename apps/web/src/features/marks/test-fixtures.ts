import type {
  AthleteMarks,
  AthleteRecords,
  CompetitionMarkEntry,
  PersonalMarkEntry,
  RecordMark,
  TrainingMarkEntry,
} from '@escolinha/api-client';
import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import {
  ATHLETE_ID,
  managementUser,
  mockCatalogs,
  mockCoachProfile,
  mockProfile,
} from '@/features/athletes/test-fixtures';
import { LONG_JUMP, MIDDLE, mockDisciplines, SPRINT } from '@/features/events/result-fixtures';
import { coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

export const of = (d: typeof SPRINT) => ({ id: d.id, name: d.name, measurement: d.measurement });

export function recordMark(overrides: Partial<RecordMark> = {}): RecordMark {
  return {
    value: 13100,
    mark: '13,10',
    date: '2026-11-20',
    source: 'competition_result',
    origin: 'competition',
    title: 'Copa Rio Verde',
    timing: 'electronic',
    wind: null,
    enteredAs: 'staff',
    corrected: false,
    ...overrides,
  };
}

export function records(overrides: Partial<AthleteRecords> = {}): AthleteRecords {
  return {
    speed: { ...recordMark(), discipline: of(SPRINT), kmh: 27.4809 },
    highlights: [
      { discipline: of(SPRINT), record: recordMark() },
      { discipline: of(MIDDLE), record: null },
    ],
    records: [{ discipline: of(SPRINT), record: recordMark() }],
    ...overrides,
  };
}

const entry = {
  ...recordMark(),
  discipline: of(SPRINT),
  countsForRecords: true,
};

export function competitionEntry(
  overrides: Partial<CompetitionMarkEntry> = {},
): CompetitionMarkEntry {
  return {
    ...entry,
    source: 'competition_result',
    resultId: 'a1000000-0000-4000-8000-000000000001',
    eventId: 'a2000000-0000-4000-8000-000000000001',
    phase: 'final',
    ...overrides,
  };
}

export function personalEntry(overrides: Partial<PersonalMarkEntry> = {}): PersonalMarkEntry {
  return {
    ...entry,
    source: 'personal_mark',
    personalMarkId: 'b1000000-0000-4000-8000-000000000001',
    value: 13400,
    mark: '13,40',
    date: '2026-10-05',
    origin: 'training',
    title: null,
    timing: 'manual',
    enteredAs: 'family',
    level: null,
    city: null,
    state: null,
    position: null,
    notes: null,
    canEdit: true,
    ...overrides,
  };
}

export function trainingEntry(overrides: Partial<TrainingMarkEntry> = {}): TrainingMarkEntry {
  return {
    ...entry,
    source: 'training',
    value: 13800,
    mark: '13,80',
    date: '2026-09-15',
    origin: 'training',
    title: 'Tiros de 100',
    timing: 'manual',
    enteredAs: null,
    feedbackId: 'c1000000-0000-4000-8000-000000000001',
    itemId: 'c2000000-0000-4000-8000-000000000001',
    setNumber: 2,
    typedMark: '13,80',
    typedValue: 13800,
    reviewState: 'counted',
    reason: null,
    canReview: false,
    ...overrides,
  };
}

/** Answers both reads; `urls` collects what was asked. */
export function mockMarks({
  record = () => records(),
  marks = () => [competitionEntry()],
  series = () => [],
  canAddMark = true,
}: {
  record?: () => AthleteRecords;
  marks?: () => AthleteMarks['marks'];
  /** The chart series, sent only when one discipline is asked for. */
  series?: () => AthleteMarks['series'];
  canAddMark?: boolean;
} = {}) {
  const urls: URL[] = [];
  server.use(
    http.get('*/api/athletes/:id/records', ({ request }) => {
      urls.push(new URL(request.url));
      return HttpResponse.json(record());
    }),
    http.get('*/api/athletes/:id/marks', ({ request }) => {
      const url = new URL(request.url);
      urls.push(url);
      const discipline = url.searchParams.get('disciplineId');
      return HttpResponse.json({
        marks: marks().filter((m) => !discipline || m.discipline.id === discipline),
        series: discipline ? series() : [],
        canAddMark,
      });
    }),
  );
  return urls;
}

export function seriesPoint(
  overrides: Partial<AthleteMarks['series'][number]> = {},
): AthleteMarks['series'][number] {
  return {
    date: '2026-10-05',
    value: 13400,
    mark: '13,40',
    origin: 'training',
    source: 'personal_mark',
    corrected: false,
    record: false,
    ...overrides,
  };
}

/** Records every write to `path` and answers with `status`. */
export function mockMarkWrite(
  method: 'post' | 'put' | 'patch' | 'delete',
  path: string,
  response: () => Response = () => new HttpResponse(null, { status: 204 }),
) {
  const calls: { url: string; body: unknown }[] = [];
  server.use(
    http[method](path, async ({ request }) => {
      const text = await request.text();
      calls.push({ url: request.url, body: text ? JSON.parse(text) : null });
      return response();
    }),
  );
  return calls;
}

export async function openMarks(user = managementUser, path = `/atletas/${ATHLETE_ID}`) {
  mockSession(user);
  mockCatalogs();
  mockDisciplines([SPRINT, MIDDLE, LONG_JUMP]);
  if (user === coachUser) mockCoachProfile();
  else mockProfile();
  renderRoutes(`${path}?aba=marcas`);
  await screen.findByRole('tab', { name: 'Marcas', selected: true });
}

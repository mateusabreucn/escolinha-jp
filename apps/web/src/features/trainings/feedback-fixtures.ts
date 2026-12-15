import type {
  AssignmentFeedbackList,
  AthleteWeek,
  Feedback,
  FeedbackComment,
  FeedbackCommentThread,
  Training,
} from '@escolinha/api-client';
import { isoWeekRange } from '@escolinha/shared';
import { http, HttpResponse } from 'msw';
import { recordOf, type Recorded } from '@/features/groups/test-fixtures';
import { athleteNews } from '@/test/news-mocks';
import { server } from '@/test/msw-server';
import { ASSIGNMENT_ID, TRACK, WEEK } from './assignment-fixtures';
import { block, item, training } from './test-fixtures';

export const SPRINT_ITEM = '00000000-0000-4000-8000-0000000000a1';
export const JUMP_ITEM = '00000000-0000-4000-8000-0000000000a2';
export const PLAIN_ITEM = '00000000-0000-4000-8000-0000000000a3';

/** A sprint of 3 recorded sets, a jump with no sets (one repetition) and an unrecorded warm-up. */
export function recordingTraining(overrides: Partial<Training> = {}): Training {
  return training({
    blocks: [
      block({ items: [item({ id: PLAIN_ITEM, exercise: 'Corrida leve' })] }),
      block({
        id: '10000000-0000-4000-8000-000000000002',
        kind: 'main',
        position: 2,
        items: [
          item({
            id: SPRINT_ITEM,
            exercise: 'Tiros de 100 m',
            sets: 3,
            recordsResult: true,
            resultMeasurement: 'time',
          }),
          item({
            id: JUMP_ITEM,
            position: 2,
            exercise: 'Salto em distância',
            recordsResult: true,
            resultMeasurement: 'distance',
          }),
        ],
      }),
    ],
    ...overrides,
  });
}

export type WeekItem = AthleteWeek['assignments'][number];

export function athleteWeekItem(overrides: Partial<WeekItem> = {}): WeekItem {
  return {
    id: ASSIGNMENT_ID,
    date: '2026-12-02',
    startTime: '19:00',
    endTime: '20:30',
    location: TRACK,
    group: { id: 'g-sub14', name: 'Sub-14 manhã' },
    training: recordingTraining(),
    seen: true,
    unreadComments: 0,
    feedback: null,
    ...overrides,
  };
}

export function athleteWeek(athleteId: string, assignments: WeekItem[], week = WEEK): AthleteWeek {
  return { athleteId, week, ...isoWeekRange(week), assignments };
}

export function feedback(overrides: Partial<Feedback> = {}): Feedback {
  return {
    completed: true,
    rpe: 7,
    mood: 'good',
    hasPain: false,
    painLocation: null,
    comment: null,
    results: [],
    updatedAt: '2026-12-02T20:00:00.000Z',
    ...overrides,
  };
}

export function comment(overrides: Partial<FeedbackComment> = {}): FeedbackComment {
  return {
    id: 'comment-1',
    author: { userId: 'user-coach', name: 'Caio Treinador' },
    body: 'Boa saída!',
    createdAt: '2026-12-02T21:00:00.000Z',
    editedAt: null,
    deletedAt: null,
    canEdit: false,
    canDelete: false,
    ...overrides,
  };
}

export function thread(comments: FeedbackComment[] = [], canPost = true): FeedbackCommentThread {
  return { canPost, comments };
}

type Answer = AssignmentFeedbackList[number];

export function answer(overrides: Partial<Answer> = {}): Answer {
  return {
    athleteId: 'athlete-bruno',
    fullName: 'Bruno Souza',
    feedback: feedback(),
    unreadComments: 0,
    ...overrides,
  };
}

/**
 * `GET /api/athletes/:id/week` answers with `answer(athleteId, week)`; records every request. The
 * answer is read on each request, so a test changes what a write would have changed.
 */
export function mockAthleteWeek(
  respond: (athleteId: string, week: string) => AthleteWeek = (id, week) =>
    athleteWeek(id, [], week),
) {
  const calls: Recorded[] = [];
  server.use(
    http.get('*/api/athletes/:id/week', async ({ request, params }) => {
      calls.push(await recordOf(request));
      const week = new URL(request.url).searchParams.get('week') ?? WEEK;
      return HttpResponse.json(respond(String(params.id), week));
    }),
    // The badge counts the same trainings, from the news route; a test that mocks it wins.
    http.get('*/api/athletes/:id/news', ({ params }) => {
      const { assignments } = respond(String(params.id), WEEK);
      const unopened = assignments.filter((item) => !item.seen).length;
      const unreadComments = assignments.reduce((sum, item) => sum + item.unreadComments, 0);
      const total = unopened + unreadComments;
      return HttpResponse.json(
        athleteNews(String(params.id), {
          unopened,
          unreadComments,
          total,
          firstNewsWeek: total > 0 ? WEEK : null,
        }),
      );
    }),
  );
  return calls;
}

/**
 * `GET …/feedback/:athleteId/comments` answers with the current value of `box.thread`; `onRead`
 * lets a test do what the API does on a read (mark it read).
 */
export function mockThread(initial: FeedbackCommentThread = thread(), onRead?: () => void) {
  const box = { thread: initial };
  const calls: Recorded[] = [];
  server.use(
    http.get('*/api/assignments/:id/feedback/:athleteId/comments', async ({ request }) => {
      calls.push(await recordOf(request));
      onRead?.();
      return HttpResponse.json(box.thread);
    }),
  );
  return { box, calls };
}

/** `POST /api/assignments/:id/seen`; records every request. */
export function mockSeen(onSeen?: (assignmentId: string) => void) {
  const calls: Recorded[] = [];
  server.use(
    http.post('*/api/assignments/:id/seen', async ({ request, params }) => {
      calls.push(await recordOf(request));
      onSeen?.(String(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return calls;
}

/** `GET /api/assignments/:id/feedback` answers with the current value of `box.answers`. */
export function mockAnswers(initial: AssignmentFeedbackList = []) {
  const box = { answers: initial };
  const calls: Recorded[] = [];
  server.use(
    http.get('*/api/assignments/:id/feedback', async ({ request }) => {
      calls.push(await recordOf(request));
      return HttpResponse.json(box.answers);
    }),
  );
  return { box, calls };
}

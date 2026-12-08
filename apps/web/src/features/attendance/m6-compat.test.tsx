import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { readMarks, readRollCall } from './offline-db';
import { storeOpenedRollCall } from './offline-queue';
import {
  ANA,
  ASSIGNMENT_ID,
  DAVI,
  EVENT_ID,
  EVENT_SESSION_ID,
  ROLL_CALL_PATH,
  SESSION_ID,
  TODAY,
  applyAll,
  eventSession,
  goOffline,
  record,
  useDeviceClock,
  type SentMark,
} from './test-fixtures';

useDeviceClock();

const HEADER = {
  title: 'Velocidade e saída',
  targetName: 'Sub-14 manhã',
  date: TODAY,
  startTime: '08:00',
  endTime: '09:30',
  locationName: 'Pista do JP',
};

/**
 * The database exactly as the M6 code wrote it (version 1, these stores and indexes, these object
 * shapes), built here with the raw API so that no M7 code takes part in writing it.
 */
function writeM6Database(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('escolinha-attendance', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      const rollCalls = db.createObjectStore('rollCalls', { keyPath: ['userId', 'sessionId'] });
      rollCalls.createIndex('byAssignment', ['userId', 'assignmentId']);
      const marks = db.createObjectStore('marks', { keyPath: 'id', autoIncrement: true });
      marks.createIndex('byUser', 'userId');
      db.createObjectStore('session');
    };
    request.onerror = () => reject(new Error(request.error?.message));
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(['rollCalls', 'marks', 'session'], 'readwrite');
      tx.objectStore('rollCalls').put({
        userId: coachUser.id,
        sessionId: SESSION_ID,
        assignmentId: ASSIGNMENT_ID,
        header: HEADER,
        openedAt: `${TODAY}T14:55:00.000Z`,
        records: [record(), record({ athleteId: DAVI, fullName: 'Davi Rocha' })],
        clockOffsetMs: 0,
        lastMarkedAt: `${TODAY}T14:58:00.001Z`,
        revision: 0,
        removedAthletes: {},
      });
      const marks = tx.objectStore('marks');
      const mark = {
        userId: coachUser.id,
        sessionId: SESSION_ID,
        assignmentId: ASSIGNMENT_ID,
        state: 'pending',
        reason: null,
      };
      marks.add({
        ...mark,
        athleteId: ANA,
        fullName: 'Ana Lima',
        status: 'present',
        markedAt: `${TODAY}T14:58:00.000Z`,
      });
      marks.add({
        ...mark,
        athleteId: DAVI,
        fullName: 'Davi Rocha',
        status: 'absent',
        markedAt: `${TODAY}T14:58:00.001Z`,
      });
      tx.objectStore('session').put(
        {
          id: coachUser.id,
          personId: coachUser.personId,
          fullName: coachUser.fullName,
          roles: coachUser.roles,
          derived: coachUser.derived,
        },
        'current',
      );
      tx.onerror = () => reject(new Error(tx.error?.message));
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
    };
  });
}

/** The version, stores and indexes the phone has now. */
function schema(): Promise<{ version: number; stores: Record<string, string[]> }> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('escolinha-attendance');
    request.onerror = () => reject(new Error(request.error?.message));
    request.onsuccess = () => {
      const db = request.result;
      const names = [...db.objectStoreNames];
      const tx = db.transaction(names, 'readonly');
      const stores = Object.fromEntries(
        names.map((name) => [name, [...tx.objectStore(name).indexNames]]),
      );
      db.close();
      resolve({ version: db.version, stores });
    };
  });
}

const M6_SCHEMA = {
  version: 1,
  stores: { marks: ['byUser'], rollCalls: ['byAssignment'], session: [] },
};

/** Signed in as the coach, answering every batch and noting which session it went to. */
function mockSync() {
  mockSession(coachUser);
  const sent: { sessionId: string; records: SentMark[] }[] = [];
  server.use(
    http.put('*/api/attendance/sessions/:id/records', async ({ request, params }) => {
      const body = (await request.json()) as { records: SentMark[] };
      sent.push({ sessionId: String(params.id), records: body.records });
      return applyAll(body.records);
    }),
  );
  return sent;
}

const sentByM6 = [
  { athleteId: ANA, status: 'present', markedAt: `${TODAY}T14:58:00.000Z` },
  { athleteId: DAVI, status: 'absent', markedAt: `${TODAY}T14:58:00.001Z` },
];

describe('a database written by the M6 code', () => {
  it('has its queued training marks sent and acknowledged, with no version change', async () => {
    await writeM6Database();
    const sent = mockSync();

    renderRoutes('/semana');

    await waitFor(async () => expect(await readMarks(coachUser.id)).toEqual([]));
    expect(sent).toEqual([{ sessionId: SESSION_ID, records: sentByM6 }]);
    const stored = await readRollCall(coachUser.id, {
      kind: 'training',
      assignmentId: ASSIGNMENT_ID,
    });
    expect(stored?.records.map(({ athleteId, status }) => [athleteId, status])).toEqual([
      [ANA, 'present'],
      [DAVI, 'absent'],
    ]);
    expect(await schema()).toEqual(M6_SCHEMA);
  });

  it('still links its marks to the training roll call', async () => {
    await writeM6Database();
    goOffline();
    server.use(http.get('*/api/auth/me', () => HttpResponse.json(coachUser)));

    renderRoutes('/semana');

    expect(
      await screen.findByRole('link', { name: '2 marcações aguardando internet' }),
    ).toHaveAttribute('href', ROLL_CALL_PATH);
  });

  it('takes an event roll call beside the training one, in the same stores', async () => {
    await writeM6Database();
    await storeOpenedRollCall(coachUser.id, eventSession(), HEADER, 0);

    const training = await readRollCall(coachUser.id, {
      kind: 'training',
      assignmentId: ASSIGNMENT_ID,
    });
    const event = await readRollCall(coachUser.id, {
      kind: 'event',
      eventId: EVENT_ID,
      date: TODAY,
    });
    expect(training?.sessionId).toBe(SESSION_ID);
    expect(event?.sessionId).toBe(EVENT_SESSION_ID);
    expect(await readMarks(coachUser.id)).toHaveLength(2);
    expect(await schema()).toEqual(M6_SCHEMA);
  });
});

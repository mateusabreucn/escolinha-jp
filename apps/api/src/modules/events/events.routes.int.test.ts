import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { fixtures, multipartForm } from '../../../test/helpers/files.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  athletes,
  attendanceSessions,
  auditLogs,
  categories,
  eventCategories,
  eventParticipations,
  events,
  eventViews,
  files,
  foundationSettings,
  people,
  travelAuthorizations,
} from '../../db/schema/index.js';
import type * as FilesMultipart from '../files/files.multipart.js';

// Events API (M7 spec §5, M7-D2, D3, D4, D8, D11, D12, D32, D37): visibility, create, edit,
// cancel, delete, templates and the seen marker. Convocation, join and RSVP are DEV-226.

/**
 * Runs after a route has read its uploaded file and before it goes on, so a test can change the
 * database exactly between the two checks of an upload. Unset, the real reader is all that runs.
 */
const afterFileRead = vi.hoisted(() => ({ run: undefined as (() => Promise<void>) | undefined }));

vi.mock('../files/files.multipart.js', async (importOriginal) => {
  const original = await importOriginal<typeof FilesMultipart>();
  return {
    ...original,
    readSingleFile: async (...args: Parameters<typeof original.readSingleFile>) => {
      const file = await original.readSingleFile(...args);
      await afterFileRead.run?.();
      return file;
    },
  };
});

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let gate: postgres.Sql;
let storageDir: string;
const db = () => connection.db;

/** 12:00 in Rio Verde on Tue 8 December 2026. */
const NOW = new Date('2026-12-08T15:00:00Z');
const UNKNOWN = '99999999-9999-4999-8999-999999999999';
const COOKIE = 'jp_session';

const f = feedbackFixtures(db, () => app, 'events');
const { call, caller } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-events-'));
  app = await buildApp({
    config: testConfig(database.url, { localStorageDir: storageDir }),
    db: connection.db,
    now: () => NOW,
  });
  gate = postgres(database.url, { max: 2, onnotice: () => undefined });
});

afterAll(async () => {
  await app.close();
  await gate.end({ timeout: 2 });
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

type NewEvent = Partial<typeof events.$inferInsert>;

/** An event stored directly, as management would have created it. */
async function insertEvent(values: NewEvent = {}): Promise<string> {
  const creator = await caller(['management']);
  const [row] = await db()
    .insert(events)
    .values({
      title: 'Festival de Natal',
      type: 'social',
      access: 'exclusive',
      startsAt: new Date('2026-12-12T11:00:00Z'),
      endsAt: new Date('2026-12-12T15:00:00Z'),
      createdBy: creator.userId,
      ...values,
    })
    .returning({ id: events.id });
  return row!.id;
}

async function participate(eventId: string, athleteId: string, extra = {}) {
  const staff = await caller(['management']);
  const [row] = await db()
    .insert(eventParticipations)
    .values({ eventId, athleteId, origin: 'convoked', addedBy: staff.userId, ...extra })
    .returning({ id: eventParticipations.id });
  return row!.id;
}

/** One version of a participation's signed authorization, as an upload and a review leave it. */
async function sendAuthorization(
  participationId: string,
  version: number,
  status: 'pending' | 'approved' | 'resubmit_requested',
) {
  const staff = await caller(['management']);
  const [file] = await db()
    .insert(files)
    .values({
      storageKey: `files/${randomUUID()}`,
      bucket: 'local',
      originalName: 'Autorizacao assinada.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1,
      kind: 'travel_authorization',
      uploadedBy: staff.userId,
    })
    .returning({ id: files.id });
  await db()
    .insert(travelAuthorizations)
    .values({
      participationId,
      version,
      status,
      fileId: file!.id,
      uploadedBy: staff.userId,
      ...(status === 'pending' ? {} : { reviewedBy: staff.userId, reviewedAt: NOW }),
      ...(status === 'resubmit_requested' ? { reviewNote: 'Assinatura ilegível' } : {}),
    });
}

interface FamilyAthlete {
  athleteId: string;
  canUpload: boolean;
}

/** The `athletes` of the family view `who` gets of an event. */
async function familyAthletesOf(eventId: string, who: Caller): Promise<FamilyAthlete[]> {
  const response = await call('GET', `/api/events/${eventId}`, who);
  expect(response.statusCode).toBe(200);
  return response.json<{ athletes: FamilyAthlete[] }>().athletes;
}

async function canUploadOf(eventId: string, who: Caller): Promise<boolean[]> {
  return (await familyAthletesOf(eventId, who)).map((athlete) => athlete.canUpload);
}

/** A minor convoked to an event that requires the authorization, and a linked guardian. */
async function owedAuthorization(event: NewEvent = {}) {
  const athleteId = await f.createAthlete();
  const guardian = await f.guardianOf(athleteId);
  const eventId = await insertEvent({ requiresTravelAuthorization: true, ...event });
  const participationId = await participate(eventId, athleteId);
  return { athleteId, guardian, eventId, participationId };
}

async function deletePerson(athleteId: string) {
  const [row] = await db()
    .select({ personId: athletes.personId })
    .from(athletes)
    .where(eq(athletes.id, athleteId));
  await db().update(people).set({ deletedAt: NOW }).where(eq(people.id, row!.personId));
}

/** The objects written to this app's local storage. */
async function storedObjects(): Promise<string[]> {
  return (await readdir(join(storageDir, 'files'))).sort();
}

async function category(name = 'Sub-16'): Promise<string> {
  const [row] = await db()
    .insert(categories)
    .values({ name: `${name} ${Math.random()}`, position: 99 })
    .returning({ id: categories.id });
  return row!.id;
}

async function eventRow(id: string) {
  const [row] = await db().select().from(events).where(eq(events.id, id));
  return row;
}

async function auditOf(id: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'event'), eq(auditLogs.entityId, id)))
    .orderBy(asc(auditLogs.id));
}

/** Everything a refused write could have changed about one event. */
async function snapshot(id: string) {
  return {
    event: await eventRow(id),
    categories: await db().select().from(eventCategories).where(eq(eventCategories.eventId, id)),
    participations: await db()
      .select()
      .from(eventParticipations)
      .where(eq(eventParticipations.eventId, id)),
    views: await db().select().from(eventViews).where(eq(eventViews.eventId, id)),
    audit: await auditOf(id),
  };
}

const validBody = (extra: Record<string, unknown> = {}) => ({
  title: 'Copa Rio Verde de Atletismo',
  type: 'external_competition',
  access: 'exclusive',
  startsAt: '2026-12-19T08:00:00-03:00',
  endsAt: '2026-12-20T18:00:00-03:00',
  location: 'Estádio Municipal',
  city: 'Rio Verde',
  state: 'GO',
  description: 'Etapa regional.',
  infoUrl: 'https://example.org/copa',
  level: 'regional',
  organizerName: 'Federação Goiana',
  countsForAttendance: false,
  requiresTravelAuthorization: true,
  ...extra,
});

function uploadTemplate(
  url: string,
  who: Caller | null,
  content: Buffer,
  filename = 'Termo de viagem.pdf',
) {
  const { payload, headers } = multipartForm([
    { name: 'file', filename, content, contentType: 'application/pdf' },
  ]);
  return app.inject({
    method: 'PUT',
    url,
    headers: { ...headers, origin: TEST_APP_URL },
    payload,
    ...(who ? { cookies: { [COOKIE]: who.cookie } } : {}),
  });
}

interface ListRow {
  id: string;
  title: string;
  access: string;
  cancelledAt: string | null;
  participantCount: number | null;
  authorizationsToReview: number | null;
}

const listIds = (response: { json: <T>() => T }) => response.json<ListRow[]>().map((row) => row.id);

describe('GET /events', () => {
  it('lists every event of the month to management and coaches, with participant counts', async () => {
    const open = await insertEvent({ title: 'Aberto', access: 'open' });
    const exclusive = await insertEvent({ title: 'Exclusivo' });
    const otherMonth = await insertEvent({
      startsAt: new Date('2027-01-10T11:00:00Z'),
      endsAt: new Date('2027-01-10T15:00:00Z'),
    });
    await participate(exclusive, await f.createAthlete());
    await participate(exclusive, await f.createAthlete());

    for (const who of [await caller(['management']), await caller(['coach'])]) {
      const response = await call('GET', '/api/events?month=2026-12', who);
      expect(response.statusCode).toBe(200);
      const rows = response.json<ListRow[]>();
      expect(rows.map((row) => row.id)).toEqual(expect.arrayContaining([open, exclusive]));
      expect(rows.map((row) => row.id)).not.toContain(otherMonth);
      expect(rows.find((row) => row.id === exclusive)).toMatchObject({
        title: 'Exclusivo',
        access: 'exclusive',
        participantCount: 2,
        cancelledAt: null,
      });
      expect(rows.find((row) => row.id === open)?.participantCount).toBe(0);
    }
  });

  it('gives management the authorizations waiting for review per event; coaches and families get null', async () => {
    const event = await insertEvent({ requiresTravelAuthorization: true });
    const quiet = await insertEvent({ requiresTravelAuthorization: true });
    const manager = await caller(['management']);
    const cancelled = await insertEvent({
      requiresTravelAuthorization: true,
      cancelledAt: new Date('2026-12-01T12:00:00Z'),
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    await sendAuthorization(await participate(cancelled, await f.createAthlete()), 1, 'pending');
    const deletedAthlete = await f.createAthlete();
    const ownAthlete = await f.createAthlete();
    const guardian = await f.guardianOf(ownAthlete);
    const pendings = [await f.createAthlete(), await f.createAthlete(), deletedAthlete];
    for (const athlete of pendings) {
      await sendAuthorization(await participate(event, athlete), 1, 'pending');
    }
    const resubmitted = await participate(event, await f.createAthlete());
    await sendAuthorization(resubmitted, 1, 'pending');
    await sendAuthorization(resubmitted, 2, 'resubmit_requested');
    await sendAuthorization(await participate(event, await f.createAthlete()), 1, 'approved');
    await sendAuthorization(await participate(quiet, await f.createAthlete()), 1, 'approved');
    await deletePerson(deletedAthlete);
    await participate(event, ownAthlete);

    for (const who of [await caller(['management']), await caller(['admin'])]) {
      const rows = (await call('GET', '/api/events?month=2026-12', who)).json<ListRow[]>();
      expect(rows.find((row) => row.id === event)?.authorizationsToReview).toBe(2);
      expect(rows.find((row) => row.id === quiet)?.authorizationsToReview).toBe(0);
      expect(rows.find((row) => row.id === cancelled)?.authorizationsToReview).toBe(0);
    }
    for (const who of [await caller(['coach']), guardian]) {
      const rows = (await call('GET', '/api/events?month=2026-12', who)).json<ListRow[]>();
      for (const row of rows) expect(row.authorizationsToReview).toBeNull();
    }
  });

  it('shows a family open events and the exclusive ones of their athletes only, without counts', async () => {
    const athlete = await f.createAthlete();
    const guardian = await f.guardianOf(athlete);
    const open = await insertEvent({ access: 'open' });
    const theirs = await insertEvent();
    const others = await insertEvent();
    await participate(theirs, athlete);
    await participate(theirs, await f.createAthlete());
    await participate(others, await f.createAthlete());

    const response = await call('GET', '/api/events?month=2026-12', guardian);
    expect(response.statusCode).toBe(200);
    const rows = response.json<ListRow[]>();
    expect(rows.map((row) => row.id)).toEqual(expect.arrayContaining([open, theirs]));
    expect(rows.map((row) => row.id)).not.toContain(others);
    for (const row of rows) expect(row.participantCount).toBeNull();
  });

  it('shows the athlete their own exclusive event, and a user with no role open events only', async () => {
    const member = await f.athleteCaller();
    const nobody = await caller();
    const open = await insertEvent({ access: 'open' });
    const exclusive = await insertEvent();
    await participate(exclusive, member.athleteId);

    expect(listIds(await call('GET', '/api/events?month=2026-12', member))).toEqual(
      expect.arrayContaining([open, exclusive]),
    );
    const ids = listIds(await call('GET', '/api/events?month=2026-12', nobody));
    expect(ids).toContain(open);
    expect(ids).not.toContain(exclusive);
  });

  it('filters by type and keeps cancelled events, marked', async () => {
    const competition = await insertEvent({
      type: 'external_competition',
      startsAt: new Date('2026-11-05T11:00:00Z'),
      endsAt: new Date('2026-11-05T15:00:00Z'),
    });
    const meeting = await insertEvent({
      type: 'meeting',
      startsAt: new Date('2026-11-05T11:00:00Z'),
      endsAt: new Date('2026-11-05T15:00:00Z'),
      cancelledAt: new Date('2026-11-01T12:00:00Z'),
      cancelledBy: (await caller(['management'])).userId,
      cancelReason: 'Chuva',
    });
    const staff = await caller(['management']);

    const all = (await call('GET', '/api/events?month=2026-11', staff)).json<ListRow[]>();
    expect(all.find((row) => row.id === meeting)?.cancelledAt).toBe('2026-11-01T12:00:00.000Z');
    const filtered = listIds(
      await call('GET', '/api/events?month=2026-11&type=external_competition', staff),
    );
    expect(filtered).toContain(competition);
    expect(filtered).not.toContain(meeting);
  });

  it('lists a multi-day event in every month it touches, and not in the month it ends on at 00:00', async () => {
    const acrossMonths = await insertEvent({
      startsAt: new Date('2027-02-27T11:00:00Z'),
      endsAt: new Date('2027-03-02T15:00:00Z'),
    });
    // Ends at 00:00 of 1 April in Rio Verde: its last day is 31 March.
    const endsAtMidnight = await insertEvent({
      startsAt: new Date('2027-03-31T23:00:00Z'),
      endsAt: new Date('2027-04-01T03:00:00Z'),
    });
    const staff = await caller(['management']);

    expect(listIds(await call('GET', '/api/events?month=2027-02', staff))).toContain(acrossMonths);
    expect(listIds(await call('GET', '/api/events?month=2027-03', staff))).toEqual(
      expect.arrayContaining([acrossMonths, endsAtMidnight]),
    );
    expect(listIds(await call('GET', '/api/events?month=2027-04', staff))).not.toContain(
      endsAtMidnight,
    );
  });

  it.each(['list', 'event'] as const)(
    'tells browsers and proxies never to keep the %s answer',
    async (read) => {
      const athlete = await f.createAthlete();
      const guardian = await f.guardianOf(athlete);
      const id = await insertEvent();
      await participate(id, athlete);

      const url = read === 'list' ? '/api/events?month=2026-12' : `/api/events/${id}`;
      const response = await call('GET', url, guardian);
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
    },
  );

  it('answers 400 to a bad month or type and 401 without a session', async () => {
    const staff = await caller(['management']);
    for (const query of [
      '',
      '?month=2026-13',
      '?month=12-2026',
      '?month=2026-12&type=party',
      // Years the date helpers cannot handle: 400, never a 500 (DEV-225 security review).
      '?month=9999-12',
      '?month=0000-01',
    ]) {
      expect((await call('GET', `/api/events${query}`, staff)).statusCode).toBe(400);
    }
    expect((await call('GET', '/api/events?month=2026-12', null)).statusCode).toBe(401);
  });
});

describe('POST /events', () => {
  it('creates an event for management, with its categories, audited', async () => {
    const manager = await caller(['management']);
    const u16 = await category();
    const response = await call('POST', '/api/events', manager, validBody({ categoryIds: [u16] }));

    expect(response.statusCode).toBe(201);
    const body = response.json<{ id: string } & Record<string, unknown>>();
    expect(body).toMatchObject({
      view: 'full',
      title: 'Copa Rio Verde de Atletismo',
      type: 'external_competition',
      access: 'exclusive',
      startsAt: '2026-12-19T11:00:00.000Z',
      endsAt: '2026-12-20T21:00:00.000Z',
      location: 'Estádio Municipal',
      city: 'Rio Verde',
      state: 'GO',
      level: 'regional',
      organizerName: 'Federação Goiana',
      categoryIds: [u16],
      requiresTravelAuthorization: true,
      showOnWebsite: false,
      participantCount: 0,
      cancelledAt: null,
      ownTemplate: null,
      hasApprovedAuthorizations: false,
      canEdit: true,
      canCancel: true,
      canDelete: true,
    });
    expect(await eventRow(body.id)).toMatchObject({ createdBy: manager.userId });
    const audit = await auditOf(body.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'event.create', actorUserId: manager.userId });
    expect(audit[0]!.changes).toMatchObject({
      title: { before: null, after: 'Copa Rio Verde de Atletismo' },
      categoryIds: { before: null, after: [u16] },
    });
  });

  it('defaults to an exclusive event and leaves location, city and UF empty', async () => {
    const admin = await caller(['admin']);
    const response = await call('POST', '/api/events', admin, {
      title: 'Reunião de pais',
      type: 'meeting',
      startsAt: '2026-12-15T19:00:00-03:00',
      endsAt: '2026-12-15T21:00:00-03:00',
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      access: 'exclusive',
      location: null,
      city: null,
      state: null,
      countsForAttendance: false,
      requiresTravelAuthorization: false,
    });
  });

  it('accepts a 14-day event that ends at 00:00 after its 14th day', async () => {
    const manager = await caller(['management']);
    const response = await call(
      'POST',
      '/api/events',
      manager,
      validBody({ startsAt: '2027-03-01T08:00:00-03:00', endsAt: '2027-03-15T00:00:00-03:00' }),
    );
    expect(response.statusCode).toBe(201);
  });

  it.each([
    [
      'event_too_long',
      { startsAt: '2027-03-01T08:00:00-03:00', endsAt: '2027-03-15T00:00:01-03:00' },
    ],
    ['website_requires_open_event', { access: 'exclusive', showOnWebsite: true }],
    ['level_only_for_competitions', { type: 'meeting' }],
    ['validation_failed', { endsAt: '2026-12-19T08:00:00-03:00' }],
    ['validation_failed', { infoUrl: 'http://example.org' }],
    ['validation_failed', { title: '' }],
    ['validation_failed', { state: 'XX' }],
    ['category_not_found', { categoryIds: [UNKNOWN] }],
  ])('answers 400 %s and stores nothing', async (code, extra) => {
    const manager = await caller(['management']);
    const before = await db().select({ id: events.id }).from(events);
    const response = await call('POST', '/api/events', manager, validBody(extra));
    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe(code);
    expect(await db().select({ id: events.id }).from(events)).toHaveLength(before.length);
  });

  it('refuses coaches and families with 403, anonymous callers with 401, and stores nothing', async () => {
    const before = await db().select({ id: events.id }).from(events);
    for (const who of [await caller(['coach']), await f.athleteCaller(), await caller()]) {
      const response = await call('POST', '/api/events', who, validBody());
      expect(response.statusCode).toBe(403);
    }
    expect((await call('POST', '/api/events', null, validBody())).statusCode).toBe(401);
    expect(await db().select({ id: events.id }).from(events)).toHaveLength(before.length);
  });
});

describe('GET /events/:id', () => {
  it('tells management the event has approved authorizations (latest version), for the edit warning', async () => {
    const manager = await caller(['management']);
    const approved = await insertEvent({ requiresTravelAuthorization: true });
    await sendAuthorization(await participate(approved, await f.createAthlete()), 1, 'approved');
    const undone = await insertEvent({ requiresTravelAuthorization: true });
    const participation = await participate(undone, await f.createAthlete());
    await sendAuthorization(participation, 1, 'approved');
    await sendAuthorization(participation, 2, 'pending');
    const deleted = await insertEvent({ requiresTravelAuthorization: true });
    const gone = await f.createAthlete();
    await sendAuthorization(await participate(deleted, gone), 1, 'approved');
    await deletePerson(gone);

    const read = async (id: string) =>
      (await call('GET', `/api/events/${id}`, manager)).json<{
        hasApprovedAuthorizations: boolean;
      }>().hasApprovedAuthorizations;
    expect(await read(approved)).toBe(true);
    expect(await read(undone)).toBe(false);
    expect(await read(deleted)).toBe(false);
    const coachView = (await call('GET', `/api/events/${approved}`, await caller(['coach']))).json<
      Record<string, unknown>
    >();
    expect(coachView).not.toHaveProperty('hasApprovedAuthorizations');
  });

  it('answers the coach view to a coach: counts, no management flags', async () => {
    const id = await insertEvent({ showOnWebsite: false });
    await participate(id, await f.createAthlete());
    const response = await call('GET', `/api/events/${id}`, await caller(['coach']));
    expect(response.statusCode).toBe(200);
    const body = response.json<Record<string, unknown>>();
    // `athletes` lists only the coach's own athletes (DEV-226): none here.
    expect(body).toMatchObject({ view: 'coach', id, participantCount: 1, athletes: [] });
    for (const field of ['canEdit', 'canDelete', 'canCancel', 'ownTemplate']) {
      expect(body).not.toHaveProperty(field);
    }
  });

  it('answers a family 404 on an exclusive event without their participation, as for an unknown id', async () => {
    const athlete = await f.createAthlete();
    const guardian = await f.guardianOf(athlete);
    const id = await insertEvent();
    await participate(id, await f.createAthlete());

    const hidden = await call('GET', `/api/events/${id}`, guardian);
    const unknown = await call('GET', `/api/events/${UNKNOWN}`, guardian);
    expect(hidden.statusCode).toBe(404);
    expect(hidden.json()).toEqual(unknown.json());
    expect(unknown.statusCode).toBe(404);
  });

  it('shows the family view once their athlete participates: only their own participation', async () => {
    const athlete = await f.createAthlete();
    const guardian = await f.guardianOf(athlete);
    const id = await insertEvent({ requiresTravelAuthorization: true });
    await participate(id, await f.createAthlete());
    const participationId = await participate(id, athlete);

    const response = await call('GET', `/api/events/${id}`, guardian);
    expect(response.statusCode).toBe(200);
    const body = response.json<{ athletes: unknown[] } & Record<string, unknown>>();
    expect(body).toMatchObject({ view: 'family', id, access: 'exclusive' });
    expect(body).not.toHaveProperty('participantCount');
    expect(body.athletes).toEqual([
      {
        athleteId: athlete,
        name: expect.any(String) as string,
        participation: { id: participationId, origin: 'convoked', rsvp: 'pending' },
        canJoin: false,
        canAnswer: true,
        canUpload: true,
      },
    ]);
  });

  it('lists to a guardian of two only the athlete who is in the exclusive event', async () => {
    const convoked = await f.createAthlete();
    const sibling = await f.createAthlete();
    const guardian = await f.guardianOf(convoked);
    await db()
      .insert(athleteGuardians)
      .values({ athleteId: sibling, guardianPersonId: guardian.personId, relationship: 'mother' });
    const exclusive = await insertEvent();
    await participate(exclusive, convoked);
    const open = await insertEvent({ access: 'open' });

    // On an open event both are offered, so the guardian is linked to the two of them.
    expect((await familyAthletesOf(open, guardian)).map((row) => row.athleteId).sort()).toEqual(
      [convoked, sibling].sort(),
    );
    expect((await familyAthletesOf(exclusive, guardian)).map((row) => row.athleteId)).toEqual([
      convoked,
    ]);
  });

  it('lets the athlete answer but never upload the authorization', async () => {
    const member = await f.athleteCaller();
    // A minor, so the authorization is owed: only who is asking keeps the upload closed.
    await db()
      .update(people)
      .set({ birthDate: '2012-05-01' })
      .where(eq(people.id, member.personId));
    const guardian = await f.guardianOf(member.athleteId);
    const id = await insertEvent({ requiresTravelAuthorization: true });
    await participate(id, member.athleteId);

    expect(await canUploadOf(id, guardian)).toEqual([true]);
    const body = (await call('GET', `/api/events/${id}`, member)).json<{
      athletes: { canAnswer: boolean; canUpload: boolean }[];
    }>();
    expect(body.athletes).toEqual([expect.objectContaining({ canAnswer: true, canUpload: false })]);
  });

  it('offers the upload to the guardian of an athlete without a stored birth date', async () => {
    const { athleteId, eventId, guardian } = await owedAuthorization();
    const [athlete] = await db()
      .select({ personId: athletes.personId })
      .from(athletes)
      .where(eq(athletes.id, athleteId));
    await db().update(people).set({ birthDate: null }).where(eq(people.id, athlete!.personId));

    expect(await canUploadOf(eventId, guardian)).toEqual([true]);
  });

  it("closes the authorization upload once the event's last day is over", async () => {
    // Over since this morning, but today is still its last day.
    const today = await owedAuthorization({
      startsAt: new Date('2026-12-08T11:00:00Z'),
      endsAt: new Date('2026-12-08T13:00:00Z'),
    });
    // Ended at 00:00 of today: its last day was yesterday.
    const yesterday = await owedAuthorization({
      startsAt: new Date('2026-12-07T23:00:00Z'),
      endsAt: new Date('2026-12-08T03:00:00Z'),
    });

    expect(await canUploadOf(today.eventId, today.guardian)).toEqual([true]);
    expect(await canUploadOf(yesterday.eventId, yesterday.guardian)).toEqual([false]);
  });

  it.each(['pending', 'approved'] as const)(
    'closes the authorization upload while the latest one is %s',
    async (status) => {
      const { eventId, guardian, participationId } = await owedAuthorization();
      expect(await canUploadOf(eventId, guardian)).toEqual([true]);

      await sendAuthorization(participationId, 1, status);
      expect(await canUploadOf(eventId, guardian)).toEqual([false]);
    },
  );

  it('decides the authorization upload by the latest version, not an earlier one', async () => {
    const { eventId, guardian, participationId } = await owedAuthorization();
    await sendAuthorization(participationId, 1, 'resubmit_requested');
    expect(await canUploadOf(eventId, guardian)).toEqual([true]);

    await sendAuthorization(participationId, 2, 'pending');
    expect(await canUploadOf(eventId, guardian)).toEqual([false]);
  });

  it('offers "Participar" on an open event that has not started, and nothing after the start', async () => {
    const athlete = await f.createAthlete();
    const guardian = await f.guardianOf(athlete);
    const upcoming = await insertEvent({ access: 'open' });
    const started = await insertEvent({
      access: 'open',
      startsAt: new Date('2026-12-08T11:00:00Z'),
      endsAt: new Date('2026-12-08T20:00:00Z'),
    });

    const body = (await call('GET', `/api/events/${upcoming}`, guardian)).json<{
      athletes: unknown[];
    }>();
    expect(body.athletes).toEqual([
      {
        athleteId: athlete,
        name: expect.any(String) as string,
        participation: null,
        canJoin: true,
        canAnswer: false,
        canUpload: false,
      },
    ]);
    const late = (await call('GET', `/api/events/${started}`, guardian)).json<{
      athletes: { canJoin: boolean }[];
    }>();
    expect(late.athletes[0]?.canJoin).toBe(false);
  });

  it('answers 401 without a session and 400 to an id that is not a uuid', async () => {
    const id = await insertEvent({ access: 'open' });
    expect((await call('GET', `/api/events/${id}`, null)).statusCode).toBe(401);
    expect((await call('GET', '/api/events/abc', await caller(['management']))).statusCode).toBe(
      400,
    );
  });
});

describe('PATCH /events/:id', () => {
  it('documents infoUrl and resultsUrl as an https address in the contract, as POST does', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/openapi.json' });
    expect(response.statusCode).toBe(200);
    type Body = { properties: Record<string, { anyOf?: { pattern?: string }[] }> };
    const spec = response.json<{
      paths: Record<
        string,
        Record<string, { requestBody: { content: { 'application/json': { schema: Body } } } }>
      >;
    }>();
    const bodyOf = (path: string, method: string) =>
      spec.paths[path]![method]!.requestBody.content['application/json'].schema.properties;
    const created = bodyOf('/api/events', 'post');
    const edited = bodyOf('/api/events/{id}', 'patch');
    for (const field of ['infoUrl', 'resultsUrl']) {
      expect(edited[field]!.anyOf).toContainEqual(
        expect.objectContaining({
          type: 'string',
          pattern: expect.stringContaining('https') as string,
        }),
      );
      expect(edited[field]).toEqual(created[field]);
    }
  });

  it('changes the fields sent and audits them with before and after', async () => {
    const manager = await caller(['management']);
    const u14 = await category('Sub-14');
    const id = await insertEvent({ access: 'open', city: 'Jataí' });

    const response = await call('PATCH', `/api/events/${id}`, manager, {
      title: 'Festival de Verão',
      city: 'Rio Verde',
      categoryIds: [u14],
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      view: 'full',
      title: 'Festival de Verão',
      city: 'Rio Verde',
      access: 'open',
      categoryIds: [u14],
    });
    const audit = await auditOf(id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'event.update',
      actorUserId: manager.userId,
      changes: {
        title: { before: 'Festival de Natal', after: 'Festival de Verão' },
        city: { before: 'Jataí', after: 'Rio Verde' },
        categoryIds: { before: [], after: [u14] },
      },
    });
  });

  /** An event with `ids` as categories, last updated long ago. */
  async function eventWithCategories(ids: string[]): Promise<string> {
    const id = await insertEvent({ updatedAt: new Date('2026-01-01T12:00:00Z') });
    await db()
      .insert(eventCategories)
      .values(ids.map((categoryId) => ({ eventId: id, categoryId })));
    return id;
  }

  async function storedCategories(id: string): Promise<string[]> {
    const rows = await db().select().from(eventCategories).where(eq(eventCategories.eventId, id));
    return rows.map((row) => row.categoryId).sort();
  }

  it('replaces the categories with the ones sent: drops, keeps and adds', async () => {
    const manager = await caller(['management']);
    const [dropped, kept, added] = [await category(), await category(), await category()];
    const id = await eventWithCategories([dropped, kept]);
    const before = await eventRow(id);

    const response = await call('PATCH', `/api/events/${id}`, manager, {
      categoryIds: [kept, added],
    });
    expect(response.statusCode).toBe(200);
    const expected = [kept, added].sort();
    expect(response.json<{ categoryIds: string[] }>().categoryIds.sort()).toEqual(expected);
    expect(await storedCategories(id)).toEqual(expected);
    expect((await eventRow(id))!.updatedAt.getTime()).toBeGreaterThan(before!.updatedAt.getTime());
    const audit = await auditOf(id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'event.update', actorUserId: manager.userId });
    expect(audit[0]!.changes).toEqual({
      categoryIds: { before: [dropped, kept].sort(), after: expected },
    });
  });

  it('removes every category with an empty list', async () => {
    const manager = await caller(['management']);
    const u14 = await category('Sub-14');
    const id = await eventWithCategories([u14]);

    const response = await call('PATCH', `/api/events/${id}`, manager, { categoryIds: [] });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ categoryIds: [] });
    expect(await storedCategories(id)).toEqual([]);
    expect((await auditOf(id))[0]!.changes).toEqual({
      categoryIds: { before: [u14], after: [] },
    });
  });

  it('does not audit the same categories sent again, in any order', async () => {
    const manager = await caller(['management']);
    const sorted = [await category(), await category()].sort();
    const id = await eventWithCategories(sorted);

    const response = await call('PATCH', `/api/events/${id}`, manager, {
      categoryIds: [...sorted].reverse(),
    });
    expect(response.statusCode).toBe(200);
    expect(await storedCategories(id)).toEqual(sorted);
    expect(await auditOf(id)).toEqual([]);
  });

  it('refuses a categories-only edit like any other edit and changes nothing', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    const guardian = await f.guardianOf(athlete);
    const exclusive = await insertEvent();
    const cancelled = await insertEvent({
      cancelledAt: new Date('2026-12-01T12:00:00Z'),
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    const before = [await snapshot(exclusive), await snapshot(cancelled)];
    const body = { categoryIds: [await category()] };
    const answer = async (id: string, who: Caller | null) => {
      const response = await call('PATCH', `/api/events/${id}`, who, body);
      return [response.statusCode, errorOf(response).code];
    };

    expect((await answer(exclusive, null))[0]).toBe(401);
    expect((await answer(exclusive, await caller(['coach'])))[0]).toBe(403);
    expect(await answer(exclusive, guardian)).toEqual([404, 'event_not_found']);
    expect(await answer(UNKNOWN, manager)).toEqual([404, 'event_not_found']);
    expect(await answer(cancelled, manager)).toEqual([409, 'event_cancelled']);
    expect([await snapshot(exclusive), await snapshot(cancelled)]).toEqual(before);
  });

  it('clears "Mostrar no site" when an open event becomes exclusive, and audits the access change', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent({ access: 'open', showOnWebsite: true });
    const response = await call('PATCH', `/api/events/${id}`, manager, { access: 'exclusive' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ access: 'exclusive', showOnWebsite: false });
    expect((await auditOf(id))[0]!.changes).toEqual({
      access: { before: 'open', after: 'exclusive' },
      showOnWebsite: { before: true, after: false },
    });
  });

  it('hides an event turned exclusive from a family without a participation at once', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    const guardian = await f.guardianOf(athlete);
    const id = await insertEvent({ access: 'open' });
    expect((await call('GET', `/api/events/${id}`, guardian)).statusCode).toBe(200);
    await call('PATCH', `/api/events/${id}`, manager, { access: 'exclusive' });
    expect((await call('GET', `/api/events/${id}`, guardian)).statusCode).toBe(404);
  });

  it.each([
    ['website_requires_open_event', {}, { showOnWebsite: true }],
    [
      'website_requires_open_event',
      { access: 'open' },
      { access: 'exclusive', showOnWebsite: true },
    ],
    ['level_only_for_competitions', {}, { level: 'state' }],
    [
      'level_only_for_competitions',
      { type: 'external_competition', level: 'state' },
      { type: 'meeting' },
    ],
    ['event_too_long', {}, { endsAt: '2026-12-31T12:00:00-03:00' }],
    [
      'validation_failed',
      {},
      { startsAt: '2026-12-12T10:00:00-03:00', endsAt: '2026-12-12T09:00:00-03:00' },
    ],
    // The stored start is 08:00 local: an end sent alone is checked against it.
    ['invalid_event_period', {}, { endsAt: '2026-12-12T08:00:00-03:00' }],
    ['validation_failed', {}, {}],
    ['category_not_found', {}, { categoryIds: [UNKNOWN] }],
  ])('answers 400 %s against the merged event and changes nothing', async (code, stored, body) => {
    const manager = await caller(['management']);
    const id = await insertEvent(stored as NewEvent);
    const before = await snapshot(id);
    const response = await call('PATCH', `/api/events/${id}`, manager, body);
    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe(code);
    expect(await snapshot(id)).toEqual(before);
  });

  it('locks "Conta na frequência" after the last day, and still edits the rest', async () => {
    const manager = await caller(['management']);
    // Ended at 00:00 of today: its last day, yesterday, is over.
    const id = await insertEvent({
      startsAt: new Date('2026-12-07T23:00:00Z'),
      endsAt: new Date('2026-12-08T03:00:00Z'),
    });
    const before = await snapshot(id);
    const locked = await call('PATCH', `/api/events/${id}`, manager, {
      countsForAttendance: true,
    });
    expect(locked.statusCode).toBe(409);
    expect(errorOf(locked).code).toBe('event_attendance_locked');
    expect(await snapshot(id)).toEqual(before);

    const other = await call('PATCH', `/api/events/${id}`, manager, { title: 'Ceia' });
    expect(other.statusCode).toBe(200);
    expect(other.json()).toMatchObject({ canChangeAttendance: false });
  });

  it('changes "Conta na frequência" on the last day itself', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent({
      startsAt: new Date('2026-12-08T11:00:00Z'),
      endsAt: new Date('2026-12-08T13:00:00Z'),
    });
    const response = await call('PATCH', `/api/events/${id}`, manager, {
      countsForAttendance: true,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ countsForAttendance: true });
  });

  it('refuses any edit of a cancelled event with 409 event_cancelled', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent({
      cancelledAt: new Date('2026-12-01T12:00:00Z'),
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    const before = await snapshot(id);
    const response = await call('PATCH', `/api/events/${id}`, manager, { title: 'Outro' });
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('event_cancelled');
    expect(await snapshot(id)).toEqual(before);
  });

  it('answers 403 to a coach and a family that see the event, 404 to one that does not, 401 without a session', async () => {
    const athlete = await f.createAthlete();
    const guardian = await f.guardianOf(athlete);
    const open = await insertEvent({ access: 'open' });
    const exclusive = await insertEvent();
    const before = [await snapshot(open), await snapshot(exclusive)];

    const body = { title: 'Invadido' };
    expect(
      (await call('PATCH', `/api/events/${open}`, await caller(['coach']), body)).statusCode,
    ).toBe(403);
    expect(
      (await call('PATCH', `/api/events/${exclusive}`, await caller(['coach']), body)).statusCode,
    ).toBe(403);
    expect((await call('PATCH', `/api/events/${open}`, guardian, body)).statusCode).toBe(403);
    expect((await call('PATCH', `/api/events/${exclusive}`, guardian, body)).statusCode).toBe(404);
    expect((await call('PATCH', `/api/events/${open}`, null, body)).statusCode).toBe(401);
    expect([await snapshot(open), await snapshot(exclusive)]).toEqual(before);
  });
});

describe('POST /events/:id/cancel', () => {
  it('cancels with the reason, audited, and refuses a second cancel with 409', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent();
    const response = await call('POST', `/api/events/${id}/cancel`, manager, {
      reason: 'Previsão de chuva forte',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      view: 'full',
      cancelledAt: NOW.toISOString(),
      cancelReason: 'Previsão de chuva forte',
      canEdit: false,
      canCancel: false,
    });
    expect(await eventRow(id)).toMatchObject({ cancelledBy: manager.userId });
    const audit = await auditOf(id);
    expect(audit.map((entry) => entry.action)).toEqual(['event.cancel']);
    expect(audit[0]!.changes).toMatchObject({
      cancelReason: { before: null, after: 'Previsão de chuva forte' },
    });

    const again = await call('POST', `/api/events/${id}/cancel`, manager, { reason: 'De novo' });
    expect(again.statusCode).toBe(409);
    expect(errorOf(again).code).toBe('event_cancelled');
  });

  it('keeps a cancelled event readable by its family', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    const guardian = await f.guardianOf(athlete);
    const id = await insertEvent();
    await participate(id, athlete);
    await call('POST', `/api/events/${id}/cancel`, manager, { reason: 'Chuva' });
    const response = await call('GET', `/api/events/${id}`, guardian);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      cancelReason: 'Chuva',
      athletes: [expect.objectContaining({ canAnswer: false, canUpload: false })],
    });
  });

  it('answers 400 without a reason, 403 to a coach, 404 to an outsider, 401 anonymous; nothing changes', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent();
    const before = await snapshot(id);
    expect(
      (await call('POST', `/api/events/${id}/cancel`, manager, { reason: '' })).statusCode,
    ).toBe(400);
    const body = { reason: 'Chuva' };
    expect(
      (await call('POST', `/api/events/${id}/cancel`, await caller(['coach']), body)).statusCode,
    ).toBe(403);
    expect((await call('POST', `/api/events/${id}/cancel`, await caller(), body)).statusCode).toBe(
      404,
    );
    expect((await call('POST', `/api/events/${id}/cancel`, null, body)).statusCode).toBe(401);
    expect(await snapshot(id)).toEqual(before);
  });
});

describe('DELETE /events/:id', () => {
  it('deletes an event without participants, with its categories and seen markers, audited', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent({ access: 'open' });
    await db()
      .insert(eventCategories)
      .values({ eventId: id, categoryId: await category() });
    expect((await call('POST', `/api/events/${id}/seen`, await caller())).statusCode).toBe(204);

    const response = await call('DELETE', `/api/events/${id}`, manager);
    expect(response.statusCode).toBe(204);
    expect(await snapshot(id)).toMatchObject({
      event: undefined,
      categories: [],
      views: [],
    });
    const audit = await auditOf(id);
    expect(audit.map((entry) => entry.action)).toEqual(['event.delete']);
    expect(audit[0]!.changes).toMatchObject({
      title: { before: 'Festival de Natal', after: null },
    });
  });

  it('answers 409 event_has_participants while any participation exists', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent();
    await participate(id, await f.createAthlete(), { rsvp: 'no' });
    const before = await snapshot(id);
    const response = await call('DELETE', `/api/events/${id}`, manager);
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('event_has_participants');
    expect(await snapshot(id)).toEqual(before);
  });

  it('answers 409 event_has_attendance while a roll call session exists, even if cancelled', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent({
      cancelledAt: new Date('2026-12-01T12:00:00Z'),
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    await db()
      .insert(attendanceSessions)
      .values({ eventId: id, date: '2026-12-12', openedBy: manager.userId });
    const before = await snapshot(id);
    const response = await call('DELETE', `/api/events/${id}`, manager);
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('event_has_attendance');
    expect(await snapshot(id)).toEqual(before);
  });

  it('deletes a cancelled event that never had participants', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent({
      cancelledAt: new Date('2026-12-01T12:00:00Z'),
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    expect((await call('DELETE', `/api/events/${id}`, manager)).statusCode).toBe(204);
  });

  it('answers 403 to a coach, 404 to an outsider and to an unknown id, 401 anonymous', async () => {
    const id = await insertEvent();
    const before = await snapshot(id);
    expect((await call('DELETE', `/api/events/${id}`, await caller(['coach']))).statusCode).toBe(
      403,
    );
    expect((await call('DELETE', `/api/events/${id}`, await f.athleteCaller())).statusCode).toBe(
      404,
    );
    expect((await call('DELETE', `/api/events/${id}`, null)).statusCode).toBe(401);
    expect(
      (await call('DELETE', `/api/events/${UNKNOWN}`, await caller(['management']))).statusCode,
    ).toBe(404);
    expect(await snapshot(id)).toEqual(before);
  });

  it('waits for a participation being created at that moment and answers 409, never a 500', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent();
    const athlete = await f.createAthlete();
    // Another transaction creates a participation and has not committed yet.
    const other = await gate.reserve();
    try {
      await other`begin`;
      await other`
        insert into event_participations (event_id, athlete_id, origin, added_by)
        values (${id}, ${athlete}, 'convoked', ${manager.userId})
      `;
      const pending = call('DELETE', `/api/events/${id}`, manager);
      await vi.waitFor(
        async () => {
          const [row] = await gate<{ n: number }[]>`
            select count(*)::int as n from pg_stat_activity
            where datname = current_database() and wait_event_type = 'Lock'
          `;
          expect(row?.n).toBe(1);
        },
        { timeout: 5000, interval: 20 },
      );
      await other`commit`;
      const response = await pending;
      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('event_has_participants');
    } finally {
      other.release();
    }
    expect(await eventRow(id)).toBeDefined();
  });
});

describe('PUT and GET /events/:id/template', () => {
  it("stores the event's own PDF for management, audited, and streams it to a family that sees the event", async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    const guardian = await f.guardianOf(athlete);
    const id = await insertEvent({ requiresTravelAuthorization: true });
    await participate(id, athlete);
    const content = fixtures.pdf(64);

    const upload = await uploadTemplate(`/api/events/${id}/template`, manager, content);
    expect(upload.statusCode).toBe(200);
    expect(upload.json()).toMatchObject({
      view: 'full',
      templateAvailable: true,
      ownTemplate: { name: 'Termo de viagem.pdf', uploadedAt: expect.any(String) as string },
    });
    const row = await eventRow(id);
    const [file] = await db()
      .select()
      .from(files)
      .where(eq(files.id, row!.authorizationTemplateFileId!));
    expect(file).toMatchObject({
      kind: 'event_authorization_template',
      mimeType: 'application/pdf',
    });
    expect((await auditOf(id)).at(-1)).toMatchObject({
      action: 'event.update',
      changes: { authorizationTemplateFileId: { before: null, after: file!.id } },
    });

    const download = await call('GET', `/api/events/${id}/template`, guardian);
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toBe('application/pdf');
    expect(download.headers['cache-control']).toBe('private, no-store');
    expect(download.headers['x-content-type-options']).toBe('nosniff');
    expect(download.rawPayload.equals(content)).toBe(true);
  });

  it('streams the default template from the settings when the event has none, else 404 template_missing', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent({ access: 'open' });
    const reader = await caller();

    await db().delete(foundationSettings);
    const missing = await call('GET', `/api/events/${id}/template`, reader);
    expect(missing.statusCode).toBe(404);
    expect(errorOf(missing).code).toBe('template_missing');
    expect((await call('GET', `/api/events/${id}`, reader)).json()).toMatchObject({
      templateAvailable: false,
    });

    const content = fixtures.pdf(32);
    const stored = await uploadTemplate(
      '/api/settings/competitions/travel-template',
      manager,
      content,
    );
    expect(stored.statusCode).toBe(200);
    const download = await call('GET', `/api/events/${id}/template`, reader);
    expect(download.statusCode).toBe(200);
    expect(download.rawPayload.equals(content)).toBe(true);
    expect((await call('GET', `/api/events/${id}`, reader)).json()).toMatchObject({
      templateAvailable: true,
    });
    await db().delete(foundationSettings);
  });

  it('answers 404 not_found to a family on an exclusive event without participation, as for an unknown id', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent();
    expect(
      (await uploadTemplate(`/api/events/${id}/template`, manager, fixtures.pdf())).statusCode,
    ).toBe(200);
    const outsider = await f.athleteCaller();
    const hidden = await call('GET', `/api/events/${id}/template`, outsider);
    expect(hidden.statusCode).toBe(404);
    expect(hidden.json()).toEqual(
      (await call('GET', `/api/events/${UNKNOWN}/template`, outsider)).json(),
    );
    expect((await call('GET', `/api/events/${id}/template`, null)).statusCode).toBe(401);
  });

  it('never serves the template by its file id through another route', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent();
    await uploadTemplate(`/api/events/${id}/template`, manager, fixtures.pdf());
    const fileId = (await eventRow(id))!.authorizationTemplateFileId!;
    const outsider = await f.athleteCaller();
    for (const url of [`/api/files/${fileId}`, `/api/files/${fileId}/download`]) {
      expect((await call('GET', url, outsider)).statusCode).toBe(404);
    }
  });

  it('refuses a file that is not a PDF with 400, a coach with 403, a cancelled event with 409; stores nothing', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent();
    const cancelled = await insertEvent({
      cancelledAt: new Date('2026-12-01T12:00:00Z'),
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    const filesBefore = await db().select({ id: files.id }).from(files);
    const before = [await snapshot(id), await snapshot(cancelled)];

    const png = await uploadTemplate(
      `/api/events/${id}/template`,
      manager,
      fixtures.png(),
      'termo.pdf',
    );
    expect(png.statusCode).toBe(400);
    expect(errorOf(png).code).toBe('file_type_not_allowed');
    expect(
      (await uploadTemplate(`/api/events/${id}/template`, await caller(['coach']), fixtures.pdf()))
        .statusCode,
    ).toBe(403);
    expect(
      (await uploadTemplate(`/api/events/${id}/template`, await f.athleteCaller(), fixtures.pdf()))
        .statusCode,
    ).toBe(404);
    expect(
      (await uploadTemplate(`/api/events/${id}/template`, null, fixtures.pdf())).statusCode,
    ).toBe(401);
    const late = await uploadTemplate(`/api/events/${cancelled}/template`, manager, fixtures.pdf());
    expect(late.statusCode).toBe(409);
    expect(errorOf(late).code).toBe('event_cancelled');

    expect(await db().select({ id: files.id }).from(files)).toHaveLength(filesBefore.length);
    expect([await snapshot(id), await snapshot(cancelled)]).toEqual(before);
  });
});

describe('PUT /events/:id/template racing a cancel', () => {
  it('answers 409 event_cancelled when the event is cancelled while the file is read, and stores nothing', async () => {
    const manager = await caller(['management']);
    const id = await insertEvent();
    const url = `/api/events/${id}/template`;
    expect((await uploadTemplate(url, manager, fixtures.pdf())).statusCode).toBe(200);
    const objects = await storedObjects();
    expect(objects).not.toHaveLength(0);
    const rows = await db().select({ id: files.id }).from(files);

    // The event is live when the route first checks it, and cancelled before the read returns.
    let cancelled: Awaited<ReturnType<typeof snapshot>> | undefined;
    afterFileRead.run = async () => {
      const response = await call('POST', `/api/events/${id}/cancel`, manager, { reason: 'Chuva' });
      expect(response.statusCode).toBe(200);
      cancelled = await snapshot(id);
    };
    try {
      const response = await uploadTemplate(url, manager, fixtures.pdf(64), 'Outro termo.pdf');
      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('event_cancelled');
    } finally {
      afterFileRead.run = undefined;
    }

    expect(cancelled?.event?.authorizationTemplateFileId).toEqual(expect.any(String));
    expect(await snapshot(id)).toEqual(cancelled);
    expect(await db().select({ id: files.id }).from(files)).toHaveLength(rows.length);
    expect(await storedObjects()).toEqual(objects);
  });
});

describe('POST /events/:id/seen', () => {
  it('marks the event seen by the caller, again on a second call', async () => {
    const member = await f.athleteCaller();
    const id = await insertEvent();
    await participate(id, member.athleteId);

    expect((await call('POST', `/api/events/${id}/seen`, member)).statusCode).toBe(204);
    expect((await call('POST', `/api/events/${id}/seen`, member)).statusCode).toBe(204);
    const rows = await db()
      .select()
      .from(eventViews)
      .where(and(eq(eventViews.eventId, id), eq(eventViews.userId, member.userId)));
    expect(rows).toEqual([expect.objectContaining({ seenAt: NOW })]);
  });

  it('answers 404 on an event the caller cannot see and 401 anonymous, writing nothing', async () => {
    const id = await insertEvent();
    expect((await call('POST', `/api/events/${id}/seen`, await f.athleteCaller())).statusCode).toBe(
      404,
    );
    expect((await call('POST', `/api/events/${id}/seen`, null)).statusCode).toBe(401);
    expect(await db().select().from(eventViews).where(eq(eventViews.eventId, id))).toEqual([]);
  });
});

describe('inactive athletes', () => {
  it('never offers "Participar" for an inactive athlete', async () => {
    const athlete = await f.createAthlete();
    await db().update(athletes).set({ status: 'inactive' }).where(eq(athletes.id, athlete));
    const guardian = await f.guardianOf(athlete);
    const id = await insertEvent({ access: 'open' });
    const body = (await call('GET', `/api/events/${id}`, guardian)).json<{
      athletes: { canJoin: boolean }[];
    }>();
    expect(body.athletes.map((row) => row.canJoin)).toEqual([false]);
    expect(
      await db()
        .select()
        .from(eventParticipations)
        .where(inArray(eventParticipations.athleteId, [athlete])),
    ).toEqual([]);
  });
});

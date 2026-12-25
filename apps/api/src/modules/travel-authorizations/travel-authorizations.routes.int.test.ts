import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { fixtures, multipartForm } from '../../../test/helpers/files.js';
import { leakyPhoto } from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athletes,
  auditLogs,
  eventParticipations,
  events,
  files,
  people,
  travelAuthorizations,
} from '../../db/schema/index.js';

// Travel authorizations (M7 spec §5, M7-D11; DEV-229): upload, versions, the streamed file, the
// review and the management queue. Minors' signed documents: every refusal leaves the database
// and the storage as they were.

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

const f = feedbackFixtures(db, () => app, 'travel');
const { call, caller } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-travel-'));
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

/** A competition asking for the term, stored directly: Sat 12 Dec, not started. */
async function insertEvent(values: NewEvent = {}): Promise<string> {
  const creator = await caller(['management']);
  const [row] = await db()
    .insert(events)
    .values({
      title: 'Copa Rio Verde',
      type: 'external_competition',
      access: 'exclusive',
      startsAt: new Date('2026-12-12T11:00:00Z'),
      endsAt: new Date('2026-12-12T20:00:00Z'),
      requiresTravelAuthorization: true,
      createdBy: creator.userId,
      ...values,
    })
    .returning({ id: events.id });
  return row!.id;
}

/** Started on Mon 7 Dec, ends on Thu 10 Dec. */
const STARTED: NewEvent = {
  startsAt: new Date('2026-12-07T11:00:00Z'),
  endsAt: new Date('2026-12-10T20:00:00Z'),
};
/** Sun 6 Dec only: its last day is over. */
const ENDED: NewEvent = {
  startsAt: new Date('2026-12-06T11:00:00Z'),
  endsAt: new Date('2026-12-06T20:00:00Z'),
};

async function participate(eventId: string, athleteId: string, extra: object = {}) {
  const staff = await caller(['management']);
  const [row] = await db()
    .insert(eventParticipations)
    .values({ eventId, athleteId, origin: 'convoked', addedBy: staff.userId, ...extra })
    .returning({ id: eventParticipations.id });
  return row!.id;
}

async function setBirthDate(athleteId: string, birthDate: string | null) {
  const [row] = await db()
    .select({ personId: athletes.personId })
    .from(athletes)
    .where(eq(athletes.id, athleteId));
  await db().update(people).set({ birthDate }).where(eq(people.id, row!.personId));
}

async function deletePerson(athleteId: string) {
  const [row] = await db()
    .select({ personId: athletes.personId })
    .from(athletes)
    .where(eq(athletes.id, athleteId));
  await db().update(people).set({ deletedAt: NOW }).where(eq(people.id, row!.personId));
}

/** A minor (born 2012) convoked to a competition asking for the term, with a linked guardian. */
async function owed(event: NewEvent = {}, participation: object = {}) {
  const athlete = await f.athleteCaller();
  const guardian = await f.guardianOf(athlete.athleteId);
  const eventId = await insertEvent(event);
  const participationId = await participate(eventId, athlete.athleteId, participation);
  return { athlete, guardian, eventId, participationId };
}

/** One version as an upload and a review leave it, stored directly. */
async function storedVersion(
  participationId: string,
  version: number,
  status: 'pending' | 'approved' | 'resubmit_requested',
): Promise<string> {
  const staff = await caller(['management']);
  const [file] = await db()
    .insert(files)
    .values({
      storageKey: `files/${randomUUID()}`,
      bucket: 'local',
      originalName: `Termo v${version}.pdf`,
      mimeType: 'application/pdf',
      sizeBytes: 1,
      kind: 'travel_authorization',
      uploadedBy: staff.userId,
    })
    .returning({ id: files.id });
  const [row] = await db()
    .insert(travelAuthorizations)
    .values({
      participationId,
      version,
      status,
      fileId: file!.id,
      uploadedBy: staff.userId,
      ...(status === 'pending' ? {} : { reviewedBy: staff.userId, reviewedAt: NOW }),
      ...(status === 'resubmit_requested' ? { reviewNote: 'Assinatura ilegível' } : {}),
    })
    .returning({ id: travelAuthorizations.id });
  return row!.id;
}

function upload(
  participationId: string,
  who: Caller | null,
  content: Buffer = fixtures.pdf(16),
  filename = 'Autorização assinada.pdf',
) {
  const { payload, headers } = multipartForm([
    { name: 'file', filename, content, contentType: 'application/pdf' },
  ]);
  return app.inject({
    method: 'POST',
    url: `/api/participations/${participationId}/travel-authorizations`,
    headers: { ...headers, origin: TEST_APP_URL },
    payload,
    ...(who ? { cookies: { [COOKIE]: who.cookie } } : {}),
  });
}

const versionsOf = (participationId: string, who: Caller | null) =>
  call('GET', `/api/participations/${participationId}/travel-authorizations`, who);
const download = (id: string, who: Caller | null) =>
  call('GET', `/api/travel-authorizations/${id}/file`, who);
const review = (id: string, who: Caller | null, body: object) =>
  call('POST', `/api/travel-authorizations/${id}/review`, who, body);
const queue = (who: Caller | null, query = '?status=pending') =>
  call('GET', `/api/travel-authorizations${query}`, who);

/** The objects written to this app's local storage. */
async function storedObjects(): Promise<string[]> {
  try {
    return (await readdir(join(storageDir, 'files'))).sort();
  } catch {
    return [];
  }
}

async function versionRows(participationId: string) {
  return db()
    .select()
    .from(travelAuthorizations)
    .where(eq(travelAuthorizations.participationId, participationId))
    .orderBy(asc(travelAuthorizations.version));
}

async function auditOf(entityIds: string[]) {
  if (entityIds.length === 0) return [];
  return db()
    .select()
    .from(auditLogs)
    .where(inArray(auditLogs.entityId, entityIds))
    .orderBy(asc(auditLogs.id));
}

/** Everything a refused authorization request could have changed. */
async function snapshot(participationId: string) {
  const versions = await versionRows(participationId);
  return {
    participation: (
      await db()
        .select()
        .from(eventParticipations)
        .where(eq(eventParticipations.id, participationId))
    )[0],
    versions,
    files: (await db().select({ id: files.id }).from(files).orderBy(asc(files.id))).map(
      (row) => row.id,
    ),
    objects: await storedObjects(),
    audit: await auditOf([participationId, ...versions.map((row) => row.id)]),
  };
}

/** Waits until exactly one backend of the test database waits for a lock. */
async function untilOneWaitsForALock() {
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
}

/**
 * Runs `request` while another transaction has run `change` and not committed yet, then commits
 * it. The request must wait for the row and see the change.
 */
async function racingCommit(
  change: (sql: postgres.ReservedSql) => Promise<unknown>,
  request: () => Promise<LightMyRequestResponse>,
): Promise<LightMyRequestResponse> {
  const other = await gate.reserve();
  try {
    await other`begin`;
    await change(other);
    const pending = request();
    await untilOneWaitsForALock();
    await other`commit`;
    return await pending;
  } finally {
    other.release();
  }
}

interface Version {
  id: string;
  participationId: string;
  version: number;
  status: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: { name: string };
  reviewedAt: string | null;
  reviewedBy: { name: string } | null;
  reviewNote: string | null;
}

describe('POST /participations/:id/travel-authorizations', () => {
  it("stores a linked guardian's signed term as version 1, pending, audited", async () => {
    const { guardian, participationId } = await owed();
    const content = fixtures.pdf(64);
    const objects = await storedObjects();

    const response = await upload(participationId, guardian, content);
    expect(response.statusCode).toBe(201);
    const body = response.json<Version>();
    expect(body).toEqual({
      id: expect.any(String) as string,
      participationId,
      version: 1,
      status: 'pending',
      originalName: 'Autorização assinada.pdf',
      mimeType: 'application/pdf',
      sizeBytes: content.length,
      uploadedAt: expect.any(String) as string,
      uploadedBy: { name: expect.stringContaining('Pessoa travel') as string },
      reviewedAt: null,
      reviewedBy: null,
      reviewNote: null,
    });
    const [row] = await versionRows(participationId);
    expect(row).toMatchObject({ id: body.id, version: 1, status: 'pending' });
    const [file] = await db().select().from(files).where(eq(files.id, row!.fileId));
    expect(file).toMatchObject({ kind: 'travel_authorization', uploadedBy: guardian.userId });
    expect(await storedObjects()).toHaveLength(objects.length + 1);
    expect(await auditOf([body.id])).toEqual([
      expect.objectContaining({
        action: 'travel_authorization.upload',
        entity: 'travel_authorization',
        actorUserId: guardian.userId,
      }),
    ]);
  });

  it.each(['jpeg', 'png'] as const)(
    'keeps a photographed term (%s) byte for byte, metadata included: it is evidence',
    async (format) => {
      const { guardian, participationId } = await owed();
      const photo = await leakyPhoto(format);

      const response = await upload(participationId, guardian, photo.bytes, 'termo');

      expect(response.statusCode).toBe(201);
      const [row] = await versionRows(participationId);
      const [file] = await db().select().from(files).where(eq(files.id, row!.fileId));
      const bytes = await readFile(join(storageDir, file!.storageKey));
      expect(bytes.equals(photo.bytes)).toBe(true);
      expect(file).toMatchObject({
        sizeBytes: photo.bytes.length,
        sha256: createHash('sha256').update(photo.bytes).digest('hex'),
      });
    },
  );

  it('lets management upload, also as the athlete, and accepts JPEG and PNG', async () => {
    const manager = await caller(['management']);
    const { participationId } = await owed();
    const response = await upload(participationId, manager, fixtures.jpeg(), 'termo.jpg');
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ mimeType: 'image/jpeg', version: 1 });

    const both = await caller(['management']);
    const athleteId = await f.createAthlete(both.personId);
    const eventId = await insertEvent();
    const own = await participate(eventId, athleteId);
    const png = await upload(own, both, fixtures.png(), 'termo.png');
    expect(png.statusCode).toBe(201);
    expect(png.json()).toMatchObject({ mimeType: 'image/png' });
  });

  it('answers 403 travel_authorization_guardian_only to the athlete and to any coach, storing nothing', async () => {
    const { athlete, participationId } = await owed();
    const coach = await caller(['coach']);
    const before = await snapshot(participationId);

    for (const who of [athlete, coach]) {
      const response = await upload(participationId, who);
      expect(response.statusCode).toBe(403);
      expect(errorOf(response).code).toBe('travel_authorization_guardian_only');
    }
    expect(await snapshot(participationId)).toEqual(before);
  });

  it('answers 404 to another family, an athlete of another event, an unknown id; 401 anonymous; storing nothing', async () => {
    const { participationId } = await owed({ access: 'open' });
    const otherFamily = await f.guardianOf(await f.createAthlete());
    const elsewhere = await owed();
    const before = await snapshot(participationId);

    for (const who of [otherFamily, elsewhere.guardian, elsewhere.athlete]) {
      const response = await upload(participationId, who);
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('participation_not_found');
    }
    expect((await upload(UNKNOWN, await caller(['management']))).statusCode).toBe(404);
    expect((await upload(participationId, null)).statusCode).toBe(401);
    expect(await snapshot(participationId)).toEqual(before);
  });

  it('answers 409 travel_authorization_not_required for an adult, an RSVP no and an event that does not ask; storing nothing', async () => {
    const manager = await caller(['management']);
    const adult = await owed();
    await setBirthDate(adult.athlete.athleteId, '2000-01-01');
    const declined = await owed({}, { rsvp: 'no', rsvpBy: manager.userId, rsvpAt: NOW });
    const noTrip = await owed({ requiresTravelAuthorization: false });

    for (const { guardian, participationId } of [adult, declined, noTrip]) {
      const before = await snapshot(participationId);
      for (const who of [guardian, manager]) {
        const response = await upload(participationId, who);
        expect(response.statusCode).toBe(409);
        expect(errorOf(response).code).toBe('travel_authorization_not_required');
      }
      expect(await snapshot(participationId)).toEqual(before);
    }
  });

  it('requires the term of an athlete without a stored birth date (counts as a minor)', async () => {
    const { athlete, guardian, participationId } = await owed();
    await setBirthDate(athlete.athleteId, null);
    expect((await upload(participationId, guardian)).statusCode).toBe(201);
  });

  it('answers 409 _under_review while the latest is pending and _approved after approval; accepts a new one after a resubmission request', async () => {
    const pending = await owed();
    await storedVersion(pending.participationId, 1, 'pending');
    const approved = await owed();
    await storedVersion(approved.participationId, 1, 'approved');

    for (const [{ guardian, participationId }, code] of [
      [pending, 'travel_authorization_under_review'],
      [approved, 'travel_authorization_approved'],
    ] as const) {
      const before = await snapshot(participationId);
      const response = await upload(participationId, guardian);
      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe(code);
      expect(await snapshot(participationId)).toEqual(before);
    }

    const again = await owed();
    await storedVersion(again.participationId, 1, 'resubmit_requested');
    const response = await upload(again.participationId, again.guardian);
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ version: 2, status: 'pending' });
    expect((await versionRows(again.participationId)).map((row) => row.status)).toEqual([
      'resubmit_requested',
      'pending',
    ]);
  });

  it('answers 409 event_cancelled on a cancelled event, storing nothing', async () => {
    const manager = await caller(['management']);
    const { guardian, participationId } = await owed({
      cancelledAt: new Date('2026-12-01T12:00:00Z'),
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    const before = await snapshot(participationId);
    for (const who of [guardian, manager]) {
      const response = await upload(participationId, who);
      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('event_cancelled');
    }
    expect(await snapshot(participationId)).toEqual(before);
  });

  it("accepts the family's upload after the start and refuses it after the last day (409 travel_authorization_closed); management still uploads", async () => {
    const started = await owed(STARTED);
    expect((await upload(started.participationId, started.guardian)).statusCode).toBe(201);

    const ended = await owed(ENDED);
    const before = await snapshot(ended.participationId);
    const late = await upload(ended.participationId, ended.guardian);
    expect(late.statusCode).toBe(409);
    expect(errorOf(late).code).toBe('travel_authorization_closed');
    expect(await snapshot(ended.participationId)).toEqual(before);
    expect((await upload(ended.participationId, await caller(['management']))).statusCode).toBe(
      201,
    );
  });

  it('refuses a file that is not a PDF, JPEG or PNG (400), storing nothing', async () => {
    const { guardian, participationId } = await owed();
    const before = await snapshot(participationId);
    const response = await upload(participationId, guardian, fixtures.html(), 'termo.pdf');
    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('file_type_not_allowed');
    expect(await snapshot(participationId)).toEqual(before);
  });

  it('leaves out an athlete whose person was deleted (404 on every route)', async () => {
    const manager = await caller(['management']);
    const { athlete, guardian, participationId } = await owed();
    const id = await storedVersion(participationId, 1, 'resubmit_requested');
    await deletePerson(athlete.athleteId);
    const before = await snapshot(participationId);
    for (const who of [manager, guardian]) {
      expect((await upload(participationId, who)).statusCode).toBe(404);
      expect((await versionsOf(participationId, who)).statusCode).toBe(404);
      expect((await download(id, who)).statusCode).toBe(404);
    }
    expect(
      (await review(id, manager, { decision: 'resubmit_requested', note: 'x' })).statusCode,
    ).toBe(404);
    expect(await snapshot(participationId)).toEqual(before);
  });
});

describe('POST /participations/:id/travel-authorizations racing other writes', () => {
  it('waits for a removal being committed: then 404 participation_not_found, never a 500, nothing stored', async () => {
    const { guardian, participationId } = await owed();
    const files0 = await snapshot(participationId);
    const response = await racingCommit(
      (sql) => sql`delete from event_participations where id = ${participationId}`,
      () => upload(participationId, guardian),
    );
    expect(response.statusCode).toBe(404);
    expect(errorOf(response).code).toBe('participation_not_found');
    expect(await storedObjects()).toEqual(files0.objects);
    expect((await snapshot(participationId)).files).toEqual(files0.files);
  });

  it('loses to an upload committed at the same moment: 409 _under_review, and its stored file is removed', async () => {
    const { guardian, participationId } = await owed();
    const staff = await caller(['management']);
    const before = await snapshot(participationId);
    const fileId = randomUUID();

    const response = await racingCommit(
      async (sql) => {
        await sql`
          insert into files (id, storage_key, bucket, original_name, mime_type, size_bytes, kind, uploaded_by)
          values (${fileId}, ${`files/${randomUUID()}`}, 'local', 'Outro.pdf', 'application/pdf', 1,
            'travel_authorization', ${staff.userId})
        `;
        await sql`
          insert into travel_authorizations (participation_id, version, file_id, uploaded_by)
          values (${participationId}, 1, ${fileId}, ${staff.userId})
        `;
      },
      () => upload(participationId, guardian),
    );
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('travel_authorization_under_review');
    const after = await snapshot(participationId);
    expect(after.versions.map((row) => row.fileId)).toEqual([fileId]);
    expect(after.files).toEqual([...before.files, fileId].sort());
    expect(after.objects).toEqual(before.objects);
  });

  it('waits for a cancel being committed: 409 event_cancelled, nothing stored', async () => {
    const manager = await caller(['management']);
    const { guardian, eventId, participationId } = await owed();
    const before = await snapshot(participationId);
    const response = await racingCommit(
      (sql) => sql`
        update events set cancelled_at = now(), cancelled_by = ${manager.userId},
          cancel_reason = 'Chuva' where id = ${eventId}
      `,
      () => upload(participationId, guardian),
    );
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('event_cancelled');
    expect(await snapshot(participationId)).toEqual(before);
  });

  it('makes a removal wait for an upload being committed: the removal then answers 409 participation_has_records', async () => {
    const manager = await caller(['management']);
    const { eventId, participationId } = await owed();
    const fileId = randomUUID();
    const response = await racingCommit(
      async (sql) => {
        await sql`
          insert into files (id, storage_key, bucket, original_name, mime_type, size_bytes, kind, uploaded_by)
          values (${fileId}, ${`files/${randomUUID()}`}, 'local', 'Termo.pdf', 'application/pdf', 1,
            'travel_authorization', ${manager.userId})
        `;
        await sql`
          insert into travel_authorizations (participation_id, version, file_id, uploaded_by)
          values (${participationId}, 1, ${fileId}, ${manager.userId})
        `;
      },
      () => call('DELETE', `/api/events/${eventId}/participations/${participationId}`, manager),
    );
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('participation_has_records');
  });
});

describe('GET /participations/:id/travel-authorizations', () => {
  interface Summary {
    participationId: string;
    required: boolean;
    status: string;
    overdue: boolean;
    canUpload: boolean;
    versions: Version[];
  }

  it('gives the athlete, a guardian and management the versions, newest first, with the reviewer and note', async () => {
    const manager = await caller(['management']);
    const { athlete, guardian, participationId } = await owed();
    await storedVersion(participationId, 1, 'resubmit_requested');
    await storedVersion(participationId, 2, 'pending');

    for (const who of [athlete, guardian, manager]) {
      const response = await versionsOf(participationId, who);
      expect(response.statusCode).toBe(200);
      const body = response.json<Summary>();
      expect(body).toMatchObject({
        participationId,
        required: true,
        status: 'pending',
        overdue: false,
        canUpload: false,
      });
      expect(body.versions.map((version) => [version.version, version.status])).toEqual([
        [2, 'pending'],
        [1, 'resubmit_requested'],
      ]);
      expect(body.versions[1]).toMatchObject({
        reviewNote: 'Assinatura ilegível',
        reviewedBy: { name: expect.stringContaining('Pessoa travel') as string },
      });
    }
  });

  it('says missing, overdue after the start and canUpload for the guardian, never for the athlete', async () => {
    const { athlete, guardian, participationId } = await owed(STARTED);
    const forGuardian = (await versionsOf(participationId, guardian)).json<Summary>();
    expect(forGuardian).toEqual({
      participationId,
      required: true,
      status: 'missing',
      overdue: true,
      canUpload: true,
      versions: [],
    });
    expect((await versionsOf(participationId, athlete)).json<Summary>().canUpload).toBe(false);
  });

  it('answers with cache-control no-store', async () => {
    const { guardian, participationId } = await owed();
    const response = await versionsOf(participationId, guardian);
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('answers 403 to any coach, 404 to another family and an unknown id, 401 anonymous', async () => {
    const { participationId } = await owed({ access: 'open' });
    await storedVersion(participationId, 1, 'pending');
    expect((await versionsOf(participationId, await caller(['coach']))).statusCode).toBe(403);
    const stranger = await f.athleteCaller();
    const hidden = await versionsOf(participationId, stranger);
    expect(hidden.statusCode).toBe(404);
    expect(errorOf(hidden).code).toBe('participation_not_found');
    expect((await versionsOf(UNKNOWN, await caller(['management']))).statusCode).toBe(404);
    expect((await versionsOf(participationId, null)).statusCode).toBe(401);
  });
});

describe('GET /travel-authorizations/:id/file', () => {
  it('streams the file with the M4-D4 headers to the athlete, a guardian and management', async () => {
    const { athlete, guardian, participationId } = await owed();
    const content = fixtures.pdf(80);
    const id = (await upload(participationId, guardian, content)).json<Version>().id;

    for (const who of [athlete, guardian, await caller(['admin'])]) {
      const response = await download(id, who);
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toBe('application/pdf');
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['content-security-policy']).toContain("default-src 'none'");
      expect(response.headers['content-disposition']).toMatch(/^inline/);
      expect(response.rawPayload.equals(content)).toBe(true);
    }
  });

  it('answers 403 to any coach and 404 travel_authorization_not_found to another family, an athlete of another event and an unknown id', async () => {
    const { guardian, participationId } = await owed({ access: 'open' });
    const id = (await upload(participationId, guardian)).json<Version>().id;
    expect((await download(id, await caller(['coach']))).statusCode).toBe(403);
    const elsewhere = await owed();
    for (const who of [await f.athleteCaller(), elsewhere.athlete, elsewhere.guardian]) {
      const response = await download(id, who);
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('travel_authorization_not_found');
    }
    expect((await download(UNKNOWN, await caller(['management']))).statusCode).toBe(404);
    expect((await download(id, null)).statusCode).toBe(401);
  });
});

describe('POST /travel-authorizations/:id/review', () => {
  it('approves the latest pending version, audited travel_authorization.approve', async () => {
    const manager = await caller(['management']);
    const { participationId } = await owed();
    const id = await storedVersion(participationId, 1, 'pending');

    const response = await review(id, manager, { decision: 'approved' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      id,
      status: 'approved',
      reviewedAt: NOW.toISOString(),
      reviewNote: null,
      reviewedBy: { name: expect.stringContaining('Pessoa travel') as string },
    });
    const [row] = await versionRows(participationId);
    expect(row).toMatchObject({ status: 'approved', reviewedBy: manager.userId });
    expect(await auditOf([id])).toEqual([
      expect.objectContaining({
        action: 'travel_authorization.approve',
        actorUserId: manager.userId,
      }),
    ]);
  });

  it('stores no review note when an approval carries one', async () => {
    const { participationId } = await owed();
    const id = await storedVersion(participationId, 1, 'pending');

    const response = await review(id, await caller(['management']), {
      decision: 'approved',
      note: 'Conferido.',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json<Version>().reviewNote).toBeNull();
    const [row] = await versionRows(participationId);
    expect(row).toMatchObject({ status: 'approved', reviewNote: null });
  });

  it('requests a new upload with a note on a pending or an approved version, audited, deleting nothing', async () => {
    const admin = await caller(['admin']);
    for (const status of ['pending', 'approved'] as const) {
      const { participationId } = await owed();
      const id = await storedVersion(participationId, 1, status);
      const response = await review(id, admin, {
        decision: 'resubmit_requested',
        note: 'Falta a assinatura do responsável.',
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        status: 'resubmit_requested',
        reviewNote: 'Falta a assinatura do responsável.',
      });
      expect(await versionRows(participationId)).toHaveLength(1);
      expect(await auditOf([id])).toEqual([
        expect.objectContaining({ action: 'travel_authorization.request_resubmission' }),
      ]);
      // Free text about a minor: the audit says the note changed, never what it says.
      expect(JSON.stringify(await auditOf([id]))).not.toContain('Falta a assinatura');
    }
  });

  it('answers 400 without a note for a new upload, 409 _decided and _not_latest, database unchanged', async () => {
    const manager = await caller(['management']);
    const { participationId } = await owed();
    const old = await storedVersion(participationId, 1, 'resubmit_requested');
    const latest = await storedVersion(participationId, 2, 'approved');
    const resubmitted = await owed();
    const asked = await storedVersion(resubmitted.participationId, 1, 'resubmit_requested');
    const before = await snapshot(participationId);
    const beforeAsked = await snapshot(resubmitted.participationId);

    const noNote = await review(latest, manager, { decision: 'resubmit_requested' });
    expect(noNote.statusCode).toBe(400);
    const decided = await review(latest, manager, { decision: 'approved' });
    expect(decided.statusCode).toBe(409);
    expect(errorOf(decided).code).toBe('travel_authorization_decided');
    const notLatest = await review(old, manager, { decision: 'approved' });
    expect(notLatest.statusCode).toBe(409);
    expect(errorOf(notLatest).code).toBe('travel_authorization_not_latest');

    const askedAgain = await review(asked, manager, { decision: 'resubmit_requested', note: 'x' });
    expect(askedAgain.statusCode).toBe(409);
    expect(errorOf(askedAgain).code).toBe('travel_authorization_decided');
    expect(await snapshot(participationId)).toEqual(before);
    expect(await snapshot(resubmitted.participationId)).toEqual(beforeAsked);
  });

  it('answers 409 event_cancelled on a cancelled event', async () => {
    const manager = await caller(['management']);
    const { participationId } = await owed({
      cancelledAt: new Date('2026-12-01T12:00:00Z'),
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    const id = await storedVersion(participationId, 1, 'pending');
    const before = await snapshot(participationId);
    const response = await review(id, manager, { decision: 'approved' });
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('event_cancelled');
    expect(await snapshot(participationId)).toEqual(before);
  });

  it('refuses the family and any coach with 403, outsiders with 404, anonymous with 401; database unchanged', async () => {
    const { athlete, guardian, participationId } = await owed({ access: 'open' });
    const id = await storedVersion(participationId, 1, 'pending');
    const before = await snapshot(participationId);
    for (const who of [athlete, guardian, await caller(['coach'])]) {
      expect((await review(id, who, { decision: 'approved' })).statusCode).toBe(403);
    }
    const elsewhere = await owed();
    for (const who of [await f.athleteCaller(), elsewhere.guardian]) {
      const response = await review(id, who, { decision: 'approved' });
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('travel_authorization_not_found');
    }
    expect(
      (await review(UNKNOWN, await caller(['management']), { decision: 'approved' })).statusCode,
    ).toBe(404);
    expect((await review(id, null, { decision: 'approved' })).statusCode).toBe(401);
    expect(await snapshot(participationId)).toEqual(before);
  });

  it('refuses the family before taking any lock: a held event lock does not delay the 403', async () => {
    const { guardian, eventId, participationId } = await owed();
    const id = await storedVersion(participationId, 1, 'pending');
    const other = await gate.reserve();
    try {
      await other`begin`;
      await other`select id from events where id = ${eventId} for update`;
      // Waiting for the event row would only end at the commit below, after this assertion.
      expect((await review(id, guardian, { decision: 'approved' })).statusCode).toBe(403);
      expect((await upload(participationId, await caller(['coach']))).statusCode).toBe(403);
    } finally {
      await other`commit`;
      other.release();
    }
  });

  it('waits for a review being committed: the second answers 409 travel_authorization_decided', async () => {
    const manager = await caller(['management']);
    const { participationId } = await owed();
    const id = await storedVersion(participationId, 1, 'pending');
    const response = await racingCommit(
      (sql) => sql`
        update travel_authorizations set status = 'resubmit_requested',
          reviewed_by = ${manager.userId}, reviewed_at = now(), review_note = 'Ilegível'
        where id = ${id}
      `,
      () => review(id, manager, { decision: 'approved' }),
    );
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('travel_authorization_decided');
    expect(await auditOf([id])).toEqual([]);
  });
});

describe('GET /travel-authorizations?status=pending', () => {
  interface QueueRow {
    id: string;
    version: number;
    event: { id: string; title: string; startsAt: string };
    athlete: { id: string; name: string };
  }

  it('lists the latest pending versions, oldest first, without decided, cancelled or deleted ones', async () => {
    const manager = await caller(['management']);
    const first = await owed();
    const firstId = await storedVersion(first.participationId, 1, 'pending');
    const second = await owed();
    await storedVersion(second.participationId, 1, 'resubmit_requested');
    const secondId = await storedVersion(second.participationId, 2, 'pending');
    const approved = await owed();
    const approvedId = await storedVersion(approved.participationId, 1, 'approved');
    const cancelled = await owed({
      cancelledAt: new Date('2026-12-01T12:00:00Z'),
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    const cancelledId = await storedVersion(cancelled.participationId, 1, 'pending');
    const deleted = await owed();
    const deletedId = await storedVersion(deleted.participationId, 1, 'pending');
    await deletePerson(deleted.athlete.athleteId);
    // Only the latest version counts: an older pending one under a newer decision is not listed.
    const superseded = await owed();
    const supersededId = await storedVersion(superseded.participationId, 1, 'pending');
    await storedVersion(superseded.participationId, 2, 'approved');

    const response = await queue(manager);
    expect(response.statusCode).toBe(200);
    const rows = response.json<{ authorizations: QueueRow[] }>().authorizations;
    const ids = rows.map((row) => row.id);
    expect(ids.indexOf(firstId)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(secondId)).toBeGreaterThan(ids.indexOf(firstId));
    for (const hidden of [approvedId, cancelledId, deletedId, supersededId]) {
      expect(ids).not.toContain(hidden);
    }
    expect(rows.find((row) => row.id === secondId)).toMatchObject({
      version: 2,
      status: 'pending',
      event: { id: second.eventId, title: 'Copa Rio Verde' },
      athlete: { id: second.athlete.athleteId, name: expect.any(String) as string },
    });
  });

  it('answers with cache-control no-store', async () => {
    const response = await queue(await caller(['management']));
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('answers 403 to a coach and a family, 401 anonymous and 400 without the status', async () => {
    const { athlete, guardian } = await owed();
    for (const who of [await caller(['coach']), athlete, guardian]) {
      expect((await queue(who)).statusCode).toBe(403);
    }
    expect((await queue(null)).statusCode).toBe(401);
    expect((await queue(await caller(['management']), '')).statusCode).toBe(400);
    expect((await queue(await caller(['management']), '?status=approved')).statusCode).toBe(400);
  });
});

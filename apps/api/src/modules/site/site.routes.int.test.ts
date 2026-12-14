import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asc, desc, eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { pngImage } from '../../../test/helpers/images.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { auditLogs, files, sitePartners, siteRaces, siteSettings } from '../../db/schema/index.js';

// The site management API (M9-3, spec §5): settings, races and partners. Management and admin only
// (M9-D13); every write is audited; every refusal leaves the database exactly as it was.

const NOW = new Date('2027-03-01T12:00:00Z');
const LINK = 'https://example.org/inscricao';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
const db = () => connection.db;

const f = feedbackFixtures(db, () => app, 'site-management');
const { caller, athleteCaller, guardianOf, call } = f;

let staff: Caller;
let admin: Caller;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-site-management-'));
  app = await buildApp({
    config: testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir }),
    db: connection.db,
    now: () => NOW,
  });
  staff = await caller(['management']);
  admin = await caller(['admin']);
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await db().delete(siteRaces);
  await db().delete(sitePartners);
  await db().delete(siteSettings);
  await db().insert(siteSettings).values({ id: 1, activeCircuitYear: 2027 });
});

/** A re-encoded image in the public bucket, as `POST /site/images` leaves it. */
async function publicImage(purpose: 'hero' | 'about' | 'race' | 'logo' = 'race'): Promise<string> {
  const stored = await app.files.storePublicImage(db(), {
    bytes: await pngImage(600, 400),
    purpose,
    uploadedBy: staff.userId,
  });
  return stored.id;
}

/** A private file: not a site image, so no site field may point to it. */
async function privateFile(): Promise<string> {
  const [row] = await db()
    .insert(files)
    .values({
      storageKey: `files/private-${Math.random().toString(16).slice(2)}`,
      bucket: 'local',
      originalName: 'foto.png',
      mimeType: 'image/png',
      sizeBytes: 10,
      kind: 'athlete_photo',
      uploadedBy: staff.userId,
      isPublic: false,
    })
    .returning({ id: files.id });
  return row!.id;
}

const objectExists = (storageKey: string) =>
  access(join(storageDir, 'public', storageKey)).then(
    () => true,
    () => false,
  );

async function fileRow(id: string) {
  const [row] = await db().select().from(files).where(eq(files.id, id));
  return row;
}

async function insertRace(
  values: Partial<typeof siteRaces.$inferInsert> = {},
): Promise<typeof siteRaces.$inferSelect> {
  const [row] = await db()
    .insert(siteRaces)
    .values({
      circuitYear: 2027,
      title: '1ª Etapa',
      raceDate: '2027-04-05',
      city: 'Rio Verde',
      ...values,
    })
    .returning();
  return row!;
}

async function insertPartner(
  kind: typeof sitePartners.$inferInsert.kind,
  name: string,
  position: number,
  values: Partial<typeof sitePartners.$inferInsert> = {},
): Promise<typeof sitePartners.$inferSelect> {
  const [row] = await db()
    .insert(sitePartners)
    .values({ kind, name, position, ...values })
    .returning();
  return row!;
}

/** The audit entries, newest first: the audit log is append-only and shared by every test. */
async function auditRows(action?: string) {
  const rows = await db().select().from(auditLogs).orderBy(desc(auditLogs.id));
  return action === undefined ? rows : rows.filter((row) => row.action === action);
}

/** Everything a refusal must leave alone: the three site tables, the files and the audit log. */
async function state() {
  return JSON.stringify({
    settings: await db().select().from(siteSettings),
    races: await db().select().from(siteRaces).orderBy(asc(siteRaces.id)),
    partners: await db().select().from(sitePartners).orderBy(asc(sitePartners.id)),
    files: (await db().select({ id: files.id }).from(files)).map((row) => row.id).sort(),
    audit: (await db().select({ id: auditLogs.id }).from(auditLogs)).length,
  });
}

const parseState = (value: string) => JSON.parse(value) as { settings: unknown };

async function expectRefused(
  response: LightMyRequestResponse,
  status: number,
  code: string | null,
  before: string,
) {
  expect(response.statusCode).toBe(status);
  if (code !== null) expect(errorOf(response).code).toBe(code);
  expect(await state()).toBe(before);
}

// ---------------------------------------------------------------------------------------------
// Who may call (M9-D13): every route, every denied role, database unchanged.
// ---------------------------------------------------------------------------------------------

describe('policy site.manage: every /site route answers 401 and 403 and changes nothing', () => {
  const routes = async () => {
    const race = await insertRace();
    const partner = await insertPartner('sponsor', 'Prefeitura', 0);
    const second = await insertPartner('sponsor', 'Empresa', 1);
    return [
      ['GET', '/api/site/settings', undefined],
      ['PATCH', '/api/site/settings', { heroHeadline: 'Intruso' }],
      ['GET', '/api/site/races', undefined],
      [
        'POST',
        '/api/site/races',
        { circuitYear: 2027, title: 'Intrusa', raceDate: '2027-05-01', city: 'Rio Verde' },
      ],
      ['PATCH', `/api/site/races/${race.id}`, { title: 'Intrusa' }],
      ['DELETE', `/api/site/races/${race.id}`, undefined],
      ['POST', '/api/site/races/copy-year', { fromYear: 2027, toYear: 2028 }],
      ['GET', '/api/site/partners', undefined],
      ['POST', '/api/site/partners', { kind: 'sponsor', name: 'Intruso' }],
      ['PATCH', `/api/site/partners/${partner.id}`, { name: 'Intruso' }],
      ['DELETE', `/api/site/partners/${partner.id}`, undefined],
      ['POST', `/api/site/partners/${second.id}/move`, { direction: 'up' }],
    ] as const;
  };

  const denied: [string, () => Promise<Caller>][] = [
    ['a coach', () => caller(['coach'])],
    ['an athlete', async () => athleteCaller()],
    [
      'a guardian',
      async () => {
        const athlete = await athleteCaller();
        return guardianOf(athlete.athleteId);
      },
    ],
    ['a user with no role', () => caller([])],
  ];

  it('answers 401 to a request without a session on all twelve routes', async () => {
    const list = await routes();
    const before = await state();
    for (const [method, url, payload] of list) {
      const res = await call(method, url, null, payload);
      expect(res.statusCode, `${method} ${url}`).toBe(401);
      expect(errorOf(res).code).toBe('unauthorized');
    }
    expect(await state()).toBe(before);
  });

  it.each(denied)('answers 403 to %s on all twelve routes', async (_name, make) => {
    const who = await make();
    const list = await routes();
    const before = await state();
    for (const [method, url, payload] of list) {
      const res = await call(method, url, who, payload);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      expect(errorOf(res).code).toBe('forbidden');
    }
    expect(await state()).toBe(before);
  });

  it.each(['management', 'admin'] as const)('lets %s read the site settings', async (role) => {
    const who = await caller([role]);
    expect((await call('GET', '/api/site/settings', who)).statusCode).toBe(200);
  });
});

// ---------------------------------------------------------------------------------------------
// Settings (M9-D4, D5, D22)
// ---------------------------------------------------------------------------------------------

describe('GET and PATCH /site/settings', () => {
  it('returns the single row with its defaults', async () => {
    const res = await call('GET', '/api/site/settings', staff);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      activeCircuitYear: 2027,
      heroHeadline: null,
      heroImageFileId: null,
      heroImageUrl: null,
      aboutText: null,
      aboutNumbers: [],
      instagramUrl: null,
      whatsapp: null,
      showRaces: true,
      showAbout: true,
      showPartners: true,
      showNews: true,
      showEvents: true,
      sampleContent: false,
    });
  });

  it('creates the row when the seed never ran, with the Rio Verde year', async () => {
    await db().delete(siteSettings);
    const res = await call('GET', '/api/site/settings', staff);
    expect(res.statusCode).toBe(200);
    expect(res.json<{ activeCircuitYear: number }>().activeCircuitYear).toBe(2027);
  });

  it('saves texts, photos, números and links and audits the fields with their values', async () => {
    const hero = await publicImage('hero');
    const about = await publicImage('about');
    const body = {
      heroHeadline: 'Atletismo para todos',
      heroSubline: 'Há 17 anos formando atletas em Rio Verde',
      heroImageFileId: hero,
      aboutText: 'Somos uma **fundação** social.\n\n- esporte\n- cidadania',
      aboutImageFileId: about,
      aboutNumbers: [
        { label: 'anos de atuação', value: '17' },
        { label: 'atletas', value: '120' },
      ],
      instagramUrl: 'https://www.instagram.com/escolinhajp/',
      whatsapp: '5564999998888',
      openingHours: 'Seg a sex, 7h às 18h',
      directionsNote: 'Entrada pela rua lateral',
      mapUrl: 'https://maps.app.goo.gl/abc',
    };
    const res = await call('PATCH', '/api/site/settings', staff, body);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      ...body,
      heroImageUrl: `/api/public/media/${hero}`,
      aboutImageUrl: `/api/public/media/${about}`,
    });
    const [row] = await db().select().from(siteSettings);
    expect(row).toMatchObject({ heroHeadline: 'Atletismo para todos', whatsapp: '5564999998888' });
    expect(row!.aboutNumbers).toEqual(body.aboutNumbers);

    const [audit] = await auditRows('site.settings.update');
    expect(audit).toMatchObject({
      actorUserId: staff.userId,
      entity: 'site_settings',
    });
    const changes = audit!.changes as Record<string, { before: unknown; after: unknown }>;
    expect(changes.heroHeadline).toEqual({ before: null, after: 'Atletismo para todos' });
    expect(changes.instagramUrl).toEqual({
      before: null,
      after: 'https://www.instagram.com/escolinhajp/',
    });
    expect(changes.heroImageFileId).toEqual({ before: null, after: hero });
    expect(Object.keys(changes)).not.toContain('showRaces');
  });

  it('treats an empty string as clearing the field and trims the rest', async () => {
    await call('PATCH', '/api/site/settings', staff, { openingHours: 'Seg a sex' });
    const res = await call('PATCH', '/api/site/settings', staff, {
      openingHours: '   ',
      heroHeadline: '  Título  ',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ openingHours: null, heroHeadline: 'Título' });
  });

  it('clears a photo with null', async () => {
    const hero = await publicImage('hero');
    await call('PATCH', '/api/site/settings', staff, { heroImageFileId: hero });
    const res = await call('PATCH', '/api/site/settings', staff, { heroImageFileId: null });
    expect(res.json()).toMatchObject({ heroImageFileId: null, heroImageUrl: null });
  });

  it('changes the active year and the section switches without touching the texts', async () => {
    await call('PATCH', '/api/site/settings', staff, { heroHeadline: 'Mantido' });
    const res = await call('PATCH', '/api/site/settings', admin, {
      activeCircuitYear: 2028,
      showNews: false,
      showEvents: false,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      activeCircuitYear: 2028,
      showNews: false,
      showEvents: false,
      showRaces: true,
      heroHeadline: 'Mantido',
    });
  });

  it('clears sample_content when management saves texts or photos (comment of 2026-12-11)', async () => {
    await db().update(siteSettings).set({ sampleContent: true });
    expect((await call('GET', '/api/site/settings', staff)).json()).toMatchObject({
      sampleContent: true,
    });

    const res = await call('PATCH', '/api/site/settings', staff, { heroHeadline: 'Novo título' });

    expect(res.json()).toMatchObject({ sampleContent: false });
    const [row] = await db().select().from(siteSettings);
    expect(row!.sampleContent).toBe(false);
    const [audit] = await auditRows('site.settings.update');
    expect((audit!.changes as Record<string, unknown>).sampleContent).toEqual({
      before: true,
      after: false,
    });
  });

  it('clears sample_content when management saves a photo only', async () => {
    await db().update(siteSettings).set({ sampleContent: true });
    const about = await publicImage('about');
    const res = await call('PATCH', '/api/site/settings', staff, { aboutImageFileId: about });
    expect(res.json()).toMatchObject({ sampleContent: false });
  });

  it('keeps sample_content when only a switch or the active year changes', async () => {
    await db().update(siteSettings).set({ sampleContent: true });
    const res = await call('PATCH', '/api/site/settings', staff, {
      showNews: false,
      activeCircuitYear: 2028,
    });
    expect(res.json()).toMatchObject({ sampleContent: true });
  });

  it('never lets the client set sample_content', async () => {
    const before = await state();
    const res = await call('PATCH', '/api/site/settings', staff, { sampleContent: true });
    await expectRefused(res, 400, 'validation_failed', before);
  });

  it.each([
    ['an http Instagram URL', { instagramUrl: 'http://instagram.com/x' }, 'invalid_url'],
    ['a javascript map link', { mapUrl: 'javascript:alert(1)' }, 'invalid_url'],
    ['credentials in a URL', { instagramUrl: 'https://user:pw@instagram.com/x' }, 'invalid_url'],
    [
      'a URL of 501 characters',
      { mapUrl: `https://maps.app.goo.gl/${'a'.repeat(480)}` },
      'invalid_url',
    ],
    ['a headline of 81 characters', { heroHeadline: 'a'.repeat(81) }, 'text_too_long'],
    ['a sub-line of 161 characters', { heroSubline: 'a'.repeat(161) }, 'text_too_long'],
    ['an about text of 2001 characters', { aboutText: 'a'.repeat(2001) }, 'text_too_long'],
    [
      'five números',
      { aboutNumbers: Array.from({ length: 5 }, (_, i) => ({ label: `n${i}`, value: '1' })) },
      'too_many_numbers',
    ],
    ['a WhatsApp number with symbols', { whatsapp: '(64) 99999-8888' }, 'validation_failed'],
    ['an empty body', {}, 'validation_failed'],
    ['a year out of range', { activeCircuitYear: 1999 }, 'validation_failed'],
  ])('answers 400 for %s and changes nothing', async (_name, body, code) => {
    const before = await state();
    const res = await call('PATCH', '/api/site/settings', staff, body);
    await expectRefused(res, 400, code, before);
  });

  it('answers 400 invalid_image for a private file, an unknown id and a non-image id', async () => {
    const before = await state();
    for (const field of ['heroImageFileId', 'aboutImageFileId'] as const) {
      for (const id of [await privateFile(), '0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b']) {
        const after = await state();
        const res = await call('PATCH', '/api/site/settings', staff, { [field]: id });
        await expectRefused(res, 400, 'invalid_image', after);
      }
    }
    expect(parseState(await state()).settings).toEqual(parseState(before).settings);
  });
});

// ---------------------------------------------------------------------------------------------
// Races (M9-D2)
// ---------------------------------------------------------------------------------------------

describe('POST /site/races', () => {
  const body = {
    circuitYear: 2027,
    title: '1ª Etapa',
    raceDate: '2027-04-05',
    city: 'Rio Verde',
    place: 'Parque Municipal',
    registrationUrl: LINK,
    note: 'Lote 1 até 20/03',
  };

  it('creates a race with its banner, its status and is_sample false, and audits it', async () => {
    const banner = await publicImage('race');
    const res = await call('POST', '/api/site/races', staff, { ...body, imageFileId: banner });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      circuitYear: 2027,
      title: '1ª Etapa',
      raceDate: '2027-04-05',
      city: 'Rio Verde',
      place: 'Parque Municipal',
      registrationUrl: LINK,
      note: 'Lote 1 até 20/03',
      imageFileId: banner,
      imageUrl: `/api/public/media/${banner}`,
      status: 'open',
      isSample: false,
    });
    const [audit] = await auditRows('site.race.create');
    expect(audit).toMatchObject({
      actorUserId: staff.userId,
      entity: 'site_race',
      entityId: res.json<{ id: string }>().id,
    });
    const changes = audit!.changes as Record<string, { before: unknown; after: unknown }>;
    expect(changes.title).toEqual({ before: null, after: '1ª Etapa' });
    expect(changes.registrationUrl).toEqual({ before: null, after: LINK });
  });

  it('creates a race with only the required fields; the status is "soon" without a link', async () => {
    const res = await call('POST', '/api/site/races', admin, {
      circuitYear: 2027,
      title: '2ª Etapa',
      raceDate: '2027-06-10',
      city: 'Jataí',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      place: null,
      imageFileId: null,
      imageUrl: null,
      registrationUrl: null,
      note: null,
      status: 'soon',
    });
  });

  it('reports a race whose day has passed as closed', async () => {
    const res = await call('POST', '/api/site/races', staff, {
      ...body,
      circuitYear: 2026,
      raceDate: '2027-02-28',
    });
    expect(res.json()).toMatchObject({ status: 'closed' });
  });

  it('never lets the client set is_sample', async () => {
    const before = await state();
    const res = await call('POST', '/api/site/races', staff, { ...body, isSample: true });
    await expectRefused(res, 400, 'validation_failed', before);
  });

  it.each([
    ['an http registration link', { registrationUrl: 'http://example.org/x' }, 'invalid_url'],
    ['a note of 121 characters', { note: 'a'.repeat(121) }, 'text_too_long'],
    ['a title of 121 characters', { title: 'a'.repeat(121) }, 'text_too_long'],
    ['an impossible date', { raceDate: '2027-02-30' }, 'validation_failed'],
    ['a missing title', { title: '' }, 'validation_failed'],
  ])('answers 400 for %s and changes nothing', async (_name, change, code) => {
    const before = await state();
    const res = await call('POST', '/api/site/races', staff, { ...body, ...change });
    await expectRefused(res, 400, code, before);
  });

  it('answers 400 invalid_image for a private file and for an unknown id', async () => {
    for (const id of [await privateFile(), '0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b']) {
      const before = await state();
      const res = await call('POST', '/api/site/races', staff, { ...body, imageFileId: id });
      await expectRefused(res, 400, 'invalid_image', before);
    }
  });
});

describe('GET /site/races', () => {
  it('lists the active year by default, oldest date first, and the years that have races', async () => {
    await insertRace({ title: 'B', raceDate: '2027-06-10' });
    await insertRace({ title: 'A', raceDate: '2027-04-05' });
    await insertRace({ title: 'Antiga', circuitYear: 2026, raceDate: '2026-04-05' });
    const res = await call('GET', '/api/site/races', staff);

    expect(res.statusCode).toBe(200);
    const body = res.json<{
      year: number;
      activeYear: number;
      years: number[];
      items: { title: string; isSample: boolean }[];
    }>();
    expect(body.year).toBe(2027);
    expect(body.activeYear).toBe(2027);
    expect(body.years).toEqual([2026, 2027]);
    expect(body.items.map((item) => item.title)).toEqual(['A', 'B']);
    expect(body.items[0]).toHaveProperty('isSample', false);
  });

  it('lists another year with ?year=', async () => {
    await insertRace({ title: 'Atual' });
    await insertRace({ title: 'Antiga', circuitYear: 2026, raceDate: '2026-04-05' });
    const res = await call('GET', '/api/site/races?year=2026', staff);
    const body = res.json<{ year: number; items: { title: string }[] }>();
    expect(body.year).toBe(2026);
    expect(body.items.map((item) => item.title)).toEqual(['Antiga']);
  });

  it('answers an empty list for a year with no races, and 400 for a bad year', async () => {
    const empty = await call('GET', '/api/site/races?year=2030', staff);
    expect(empty.statusCode).toBe(200);
    expect(empty.json<{ items: unknown[] }>().items).toEqual([]);
    expect((await call('GET', '/api/site/races?year=abc', staff)).statusCode).toBe(400);
    expect((await call('GET', '/api/site/races?year=1999', staff)).statusCode).toBe(400);
  });

  it('marks a sample race in the panel list', async () => {
    await insertRace({ isSample: true });
    const res = await call('GET', '/api/site/races', staff);
    expect(res.json<{ items: { isSample: boolean }[] }>().items[0]!.isSample).toBe(true);
  });
});

describe('PATCH /site/races/:id', () => {
  it('edits a race, clears is_sample (comment of 2026-12-11) and audits before and after', async () => {
    const race = await insertRace({ isSample: true, note: 'Antiga' });
    const res = await call('PATCH', `/api/site/races/${race.id}`, staff, {
      title: '1ª Etapa do Circuito',
      note: null,
      registrationUrl: LINK,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      title: '1ª Etapa do Circuito',
      note: null,
      registrationUrl: LINK,
      isSample: false,
      status: 'open',
    });
    const [row] = await db().select().from(siteRaces).where(eq(siteRaces.id, race.id));
    expect(row).toMatchObject({ title: '1ª Etapa do Circuito', isSample: false });

    const [audit] = await auditRows('site.race.update');
    expect(audit).toMatchObject({ entity: 'site_race', entityId: race.id });
    const changes = audit!.changes as Record<string, { before: unknown; after: unknown }>;
    expect(changes.title).toEqual({ before: '1ª Etapa', after: '1ª Etapa do Circuito' });
    expect(changes.note).toEqual({ before: 'Antiga', after: null });
    expect(changes.isSample).toEqual({ before: true, after: false });
  });

  it('replaces the banner', async () => {
    const first = await publicImage();
    const second = await publicImage();
    const race = await insertRace({ imageFileId: first });
    const res = await call('PATCH', `/api/site/races/${race.id}`, staff, { imageFileId: second });
    expect(res.json()).toMatchObject({ imageFileId: second });
  });

  it('answers 404 for an unknown race and changes nothing', async () => {
    const before = await state();
    const res = await call('PATCH', '/api/site/races/0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b', staff, {
      title: 'X',
    });
    await expectRefused(res, 404, 'not_found', before);
  });

  it.each([
    ['an http link', { registrationUrl: 'http://example.org' }, 'invalid_url'],
    ['a note of 121 characters', { note: 'a'.repeat(121) }, 'text_too_long'],
    ['an empty body', {}, 'validation_failed'],
    ['is_sample from the client', { isSample: true }, 'validation_failed'],
  ])('answers 400 for %s and changes nothing', async (_name, body, code) => {
    const race = await insertRace({ isSample: true });
    const before = await state();
    const res = await call('PATCH', `/api/site/races/${race.id}`, staff, body);
    await expectRefused(res, 400, code, before);
  });

  it('answers 400 invalid_image for a private file and changes nothing', async () => {
    const race = await insertRace({ isSample: true });
    const id = await privateFile();
    const before = await state();
    const res = await call('PATCH', `/api/site/races/${race.id}`, staff, { imageFileId: id });
    await expectRefused(res, 400, 'invalid_image', before);
  });

  it('answers 400 for an id that is not a uuid', async () => {
    const res = await call('PATCH', '/api/site/races/abc', staff, { title: 'X' });
    expect(res.statusCode).toBe(400);
  });
});

describe('DELETE /site/races/:id', () => {
  it('deletes the race and removes its banner from the public bucket', async () => {
    const banner = await publicImage();
    const stored = (await fileRow(banner))!;
    expect(await objectExists(stored.storageKey)).toBe(true);
    const race = await insertRace({ imageFileId: banner });

    const res = await call('DELETE', `/api/site/races/${race.id}`, staff);

    expect(res.statusCode).toBe(204);
    expect(res.body).toBe('');
    expect(await db().select().from(siteRaces)).toEqual([]);
    expect(await fileRow(banner)).toBeUndefined();
    expect(await objectExists(stored.storageKey)).toBe(false);
    const [audit] = await auditRows('site.race.delete');
    expect(audit).toMatchObject({ entity: 'site_race', entityId: race.id });
    const changes = audit!.changes as Record<string, { before: unknown; after: unknown }>;
    expect(changes.title).toEqual({ before: '1ª Etapa', after: null });
  });

  it('deletes a race that has no banner', async () => {
    const race = await insertRace();
    expect((await call('DELETE', `/api/site/races/${race.id}`, admin)).statusCode).toBe(204);
  });

  it('keeps a banner that another row still uses', async () => {
    const banner = await publicImage();
    const stored = (await fileRow(banner))!;
    const doomed = await insertRace({ imageFileId: banner });
    await insertRace({ title: 'Outra', imageFileId: banner });

    const res = await call('DELETE', `/api/site/races/${doomed.id}`, staff);

    expect(res.statusCode).toBe(204);
    expect(await fileRow(banner)).toBeDefined();
    expect(await objectExists(stored.storageKey)).toBe(true);
  });

  it('answers 404 for an unknown race and changes nothing', async () => {
    const before = await state();
    const res = await call('DELETE', '/api/site/races/0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b', staff);
    await expectRefused(res, 404, 'not_found', before);
  });
});

describe('POST /site/races/copy-year', () => {
  async function seed2026() {
    const bannerA = await publicImage();
    const bannerB = await publicImage();
    const a = await insertRace({
      circuitYear: 2026,
      title: '1ª Etapa',
      raceDate: '2026-04-05',
      imageFileId: bannerA,
      registrationUrl: LINK,
      note: 'Lote 1',
      place: 'Parque',
    });
    const b = await insertRace({
      circuitYear: 2026,
      title: '2ª Etapa',
      raceDate: '2026-06-10',
      imageFileId: bannerB,
    });
    const noBanner = await insertRace({
      circuitYear: 2026,
      title: '3ª Etapa',
      raceDate: '2026-02-01',
    });
    return { a, b, noBanner, bannerA, bannerB };
  }

  it('copies the races of a year with dates moved by a year and a banner copy of their own', async () => {
    const { bannerA, bannerB } = await seed2026();
    const filesBefore = (await db().select({ id: files.id }).from(files)).length;

    const res = await call('POST', '/api/site/races/copy-year', staff, {
      fromYear: 2026,
      toYear: 2027,
    });

    expect(res.statusCode).toBe(201);
    const { items } = res.json<{
      items: {
        id: string;
        circuitYear: number;
        title: string;
        raceDate: string;
        imageFileId: string | null;
        registrationUrl: string | null;
        note: string | null;
        place: string | null;
        isSample: boolean;
      }[];
    }>();
    expect(items.map((item) => [item.title, item.raceDate, item.circuitYear])).toEqual([
      ['3ª Etapa', '2027-02-01', 2027],
      ['1ª Etapa', '2027-04-05', 2027],
      ['2ª Etapa', '2027-06-10', 2027],
    ]);
    expect(items[1]).toMatchObject({ registrationUrl: LINK, note: 'Lote 1', place: 'Parque' });
    expect(items[0]!.imageFileId).toBeNull();

    // Each new banner is a new file with its own object; the source banners are untouched.
    const copies = items.map((item) => item.imageFileId).filter((id): id is string => id !== null);
    expect(copies).toHaveLength(2);
    expect(new Set(copies).size).toBe(2);
    expect(copies).not.toContain(bannerA);
    expect(copies).not.toContain(bannerB);
    expect((await db().select({ id: files.id }).from(files)).length).toBe(filesBefore + 2);
    const keys = new Set<string>();
    for (const id of copies) {
      const row = (await fileRow(id))!;
      expect(row).toMatchObject({ kind: 'site_image', isPublic: true });
      keys.add(row.storageKey);
      expect(await objectExists(row.storageKey)).toBe(true);
    }
    for (const id of [bannerA, bannerB]) {
      const source = (await fileRow(id))!;
      expect(keys.has(source.storageKey)).toBe(false);
      expect(await objectExists(source.storageKey)).toBe(true);
    }
    expect((await db().select().from(siteRaces).orderBy(asc(siteRaces.raceDate))).length).toBe(6);

    const [audit] = await auditRows('site.race.copy');
    expect(audit).toMatchObject({ actorUserId: staff.userId, entity: 'site_race' });
    expect(audit!.changes).toMatchObject({
      fromYear: { before: null, after: 2026 },
      toYear: { before: null, after: 2027 },
      count: { before: null, after: 3 },
    });
  });

  it('deleting a copied race leaves the banner of the source race alone', async () => {
    const { bannerA } = await seed2026();
    const res = await call('POST', '/api/site/races/copy-year', staff, {
      fromYear: 2026,
      toYear: 2027,
    });
    const copy = res
      .json<{ items: { id: string; title: string }[] }>()
      .items.find((item) => item.title === '1ª Etapa')!;
    expect((await call('DELETE', `/api/site/races/${copy.id}`, staff)).statusCode).toBe(204);
    const source = (await fileRow(bannerA))!;
    expect(await objectExists(source.storageKey)).toBe(true);
  });

  it('moves the dates by one calendar year per year of difference', async () => {
    await insertRace({ circuitYear: 2024, title: 'Bissexta', raceDate: '2024-02-29' });
    const res = await call('POST', '/api/site/races/copy-year', staff, {
      fromYear: 2024,
      toYear: 2027,
    });
    expect(res.statusCode).toBe(201);
    expect(res.json<{ items: { raceDate: string }[] }>().items[0]!.raceDate).toBe('2027-02-28');
  });

  it('keeps the sample marker on a copy of a sample race', async () => {
    await insertRace({ circuitYear: 2026, raceDate: '2026-04-05', isSample: true });
    const res = await call('POST', '/api/site/races/copy-year', staff, {
      fromYear: 2026,
      toYear: 2027,
    });
    expect(res.json<{ items: { isSample: boolean }[] }>().items[0]!.isSample).toBe(true);
  });

  it('answers 409 year_not_empty when the target year already has a race, and changes nothing', async () => {
    await seed2026();
    await insertRace({ circuitYear: 2027, title: 'Já existe', raceDate: '2027-09-09' });
    const before = await state();
    const res = await call('POST', '/api/site/races/copy-year', staff, {
      fromYear: 2026,
      toYear: 2027,
    });
    await expectRefused(res, 409, 'year_not_empty', before);
  });

  it('answers 404 year_empty when the source year has no race, and changes nothing', async () => {
    const before = await state();
    const res = await call('POST', '/api/site/races/copy-year', staff, {
      fromYear: 2020,
      toYear: 2027,
    });
    await expectRefused(res, 404, 'year_empty', before);
  });

  it.each([
    ['the same year twice', { fromYear: 2026, toYear: 2026 }],
    ['a year out of range', { fromYear: 1999, toYear: 2027 }],
    ['a missing year', { fromYear: 2026 }],
  ])('answers 400 for %s and changes nothing', async (_name, body) => {
    await insertRace({ circuitYear: 2026, raceDate: '2026-04-05' });
    const before = await state();
    const res = await call('POST', '/api/site/races/copy-year', staff, body);
    await expectRefused(res, 400, 'validation_failed', before);
  });
});

// ---------------------------------------------------------------------------------------------
// Partners (M9-D3)
// ---------------------------------------------------------------------------------------------

async function positions(kind: typeof sitePartners.$inferInsert.kind) {
  const rows = await db()
    .select({ name: sitePartners.name, position: sitePartners.position })
    .from(sitePartners)
    .where(eq(sitePartners.kind, kind))
    .orderBy(asc(sitePartners.position));
  return rows.map((row) => `${row.position}:${row.name}`);
}

describe('POST /site/partners', () => {
  it('creates a partner at the end of its kind and audits it', async () => {
    const logo = await publicImage('logo');
    const first = await call('POST', '/api/site/partners', staff, {
      kind: 'sponsor',
      name: 'Prefeitura de Rio Verde',
      logoFileId: logo,
      linkUrl: 'https://www.rioverde.go.gov.br/',
    });
    const second = await call('POST', '/api/site/partners', staff, {
      kind: 'sponsor',
      name: 'Empresa B',
    });
    const other = await call('POST', '/api/site/partners', admin, {
      kind: 'timing',
      name: 'Cronometragem C',
    });

    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({
      kind: 'sponsor',
      name: 'Prefeitura de Rio Verde',
      logoFileId: logo,
      logoUrl: `/api/public/media/${logo}`,
      linkUrl: 'https://www.rioverde.go.gov.br/',
      position: 0,
      active: true,
      isSample: false,
    });
    expect(second.json()).toMatchObject({ position: 1, logoFileId: null, logoUrl: null });
    expect(other.json()).toMatchObject({ kind: 'timing', position: 0 });

    const firstId = first.json<{ id: string }>().id;
    const audit = (await auditRows('site.partner.create')).find((row) => row.entityId === firstId);
    expect(audit).toMatchObject({
      entity: 'site_partner',
      entityId: first.json<{ id: string }>().id,
    });
    const changes = audit!.changes as Record<string, { before: unknown; after: unknown }>;
    expect(changes.name).toEqual({ before: null, after: 'Prefeitura de Rio Verde' });
    expect(changes.kind).toEqual({ before: null, after: 'sponsor' });
  });

  it('can create an inactive partner', async () => {
    const res = await call('POST', '/api/site/partners', staff, {
      kind: 'partner',
      name: 'Pausado',
      active: false,
    });
    expect(res.json()).toMatchObject({ active: false });
  });

  it.each([
    ['an http link', { linkUrl: 'http://example.org' }, 'invalid_url'],
    ['a name of 121 characters', { name: 'a'.repeat(121) }, 'text_too_long'],
    ['an unknown kind', { kind: 'friend' }, 'validation_failed'],
    ['an empty name', { name: ' ' }, 'validation_failed'],
    ['a client position', { position: 0 }, 'validation_failed'],
    ['is_sample from the client', { isSample: true }, 'validation_failed'],
  ])('answers 400 for %s and changes nothing', async (_name, change, code) => {
    const before = await state();
    const res = await call('POST', '/api/site/partners', staff, {
      kind: 'sponsor',
      name: 'Parceiro',
      ...change,
    });
    await expectRefused(res, 400, code, before);
  });

  it('answers 400 invalid_image for a private file and changes nothing', async () => {
    const id = await privateFile();
    const before = await state();
    const res = await call('POST', '/api/site/partners', staff, {
      kind: 'sponsor',
      name: 'Parceiro',
      logoFileId: id,
    });
    await expectRefused(res, 400, 'invalid_image', before);
  });
});

describe('GET /site/partners', () => {
  it('lists every partner, active or not, by kind order and position', async () => {
    await insertPartner('insurance', 'Seguro', 0);
    await insertPartner('sponsor', 'Patrocinador 2', 1);
    await insertPartner('realization', 'Realização', 0, { isSample: true });
    await insertPartner('sponsor', 'Patrocinador 1', 0, { active: false });
    const res = await call('GET', '/api/site/partners', staff);

    expect(res.statusCode).toBe(200);
    const { items } = res.json<{ items: { name: string; isSample: boolean }[] }>();
    expect(items.map((item) => item.name)).toEqual([
      'Realização',
      'Patrocinador 1',
      'Patrocinador 2',
      'Seguro',
    ]);
    expect(items[0]!.isSample).toBe(true);
  });
});

describe('PATCH /site/partners/:id', () => {
  it('edits a partner, deactivates it, clears is_sample and audits before and after', async () => {
    const partner = await insertPartner('sponsor', 'Antigo', 0, { isSample: true });
    const res = await call('PATCH', `/api/site/partners/${partner.id}`, staff, {
      name: 'Novo nome',
      active: false,
      linkUrl: 'https://example.org/',
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      name: 'Novo nome',
      active: false,
      linkUrl: 'https://example.org/',
      isSample: false,
      kind: 'sponsor',
      position: 0,
    });
    const [audit] = await auditRows('site.partner.update');
    expect(audit).toMatchObject({ entity: 'site_partner', entityId: partner.id });
    const changes = audit!.changes as Record<string, { before: unknown; after: unknown }>;
    expect(changes.name).toEqual({ before: 'Antigo', after: 'Novo nome' });
    expect(changes.active).toEqual({ before: true, after: false });
    expect(changes.isSample).toEqual({ before: true, after: false });
  });

  it('reactivates a partner', async () => {
    const partner = await insertPartner('sponsor', 'Pausado', 0, { active: false });
    const res = await call('PATCH', `/api/site/partners/${partner.id}`, staff, { active: true });
    expect(res.json()).toMatchObject({ active: true });
  });

  it('answers 404 for an unknown partner and changes nothing', async () => {
    const before = await state();
    const res = await call(
      'PATCH',
      '/api/site/partners/0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b',
      staff,
      { name: 'X' },
    );
    await expectRefused(res, 404, 'not_found', before);
  });

  it.each([
    ['an http link', { linkUrl: 'http://example.org' }, 'invalid_url'],
    ['a name of 121 characters', { name: 'a'.repeat(121) }, 'text_too_long'],
    ['a kind change', { kind: 'partner' }, 'validation_failed'],
    ['a position change', { position: 3 }, 'validation_failed'],
    ['an empty body', {}, 'validation_failed'],
  ])('answers 400 for %s and changes nothing', async (_name, body, code) => {
    const partner = await insertPartner('sponsor', 'Parceiro', 0, { isSample: true });
    const before = await state();
    const res = await call('PATCH', `/api/site/partners/${partner.id}`, staff, body);
    await expectRefused(res, 400, code, before);
  });

  it('answers 400 invalid_image for a private file and changes nothing', async () => {
    const partner = await insertPartner('sponsor', 'Parceiro', 0, { isSample: true });
    const id = await privateFile();
    const before = await state();
    const res = await call('PATCH', `/api/site/partners/${partner.id}`, staff, {
      logoFileId: id,
    });
    await expectRefused(res, 400, 'invalid_image', before);
  });
});

describe('DELETE /site/partners/:id', () => {
  it('deletes the partner and closes the gap in its kind', async () => {
    await insertPartner('sponsor', 'A', 0);
    const middle = await insertPartner('sponsor', 'B', 1);
    await insertPartner('sponsor', 'C', 2);
    await insertPartner('partner', 'Outro', 0);

    const res = await call('DELETE', `/api/site/partners/${middle.id}`, staff);

    expect(res.statusCode).toBe(204);
    expect(await positions('sponsor')).toEqual(['0:A', '1:C']);
    expect(await positions('partner')).toEqual(['0:Outro']);
    const [audit] = await auditRows('site.partner.delete');
    expect(audit).toMatchObject({ entity: 'site_partner', entityId: middle.id });
    const changes = audit!.changes as Record<string, { before: unknown; after: unknown }>;
    expect(changes.name).toEqual({ before: 'B', after: null });
  });

  it('answers 404 for an unknown partner and changes nothing', async () => {
    const before = await state();
    const res = await call(
      'DELETE',
      '/api/site/partners/0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b',
      staff,
    );
    await expectRefused(res, 404, 'not_found', before);
  });
});

describe('POST /site/partners/:id/move', () => {
  async function three() {
    const a = await insertPartner('sponsor', 'A', 0);
    const b = await insertPartner('sponsor', 'B', 1, { active: false });
    const c = await insertPartner('sponsor', 'C', 2);
    await insertPartner('partner', 'X', 0);
    await insertPartner('partner', 'Y', 1);
    return { a, b, c };
  }

  it('moves a partner down inside its kind (an inactive neighbour counts) and audits it', async () => {
    const { a } = await three();
    const res = await call('POST', `/api/site/partners/${a.id}/move`, staff, {
      direction: 'down',
    });

    expect(res.statusCode).toBe(200);
    expect(res.json<{ items: { name: string; position: number }[] }>().items).toMatchObject([
      { name: 'B', position: 0 },
      { name: 'A', position: 1 },
      { name: 'C', position: 2 },
    ]);
    expect(await positions('sponsor')).toEqual(['0:B', '1:A', '2:C']);
    expect(await positions('partner')).toEqual(['0:X', '1:Y']);
    const [audit] = await auditRows('site.partner.move');
    expect(audit).toMatchObject({ entity: 'site_partner', entityId: a.id });
    expect(audit!.changes).toMatchObject({ position: { before: 0, after: 1 } });
  });

  it('moves a partner up and never leaves its kind', async () => {
    const { c } = await three();
    const res = await call('POST', `/api/site/partners/${c.id}/move`, admin, { direction: 'up' });
    expect(res.statusCode).toBe(200);
    expect(await positions('sponsor')).toEqual(['0:A', '1:C', '2:B']);
    expect(await positions('partner')).toEqual(['0:X', '1:Y']);
  });

  it('keeps positions contiguous after several moves', async () => {
    const { a, c } = await three();
    await call('POST', `/api/site/partners/${a.id}/move`, staff, { direction: 'down' });
    await call('POST', `/api/site/partners/${a.id}/move`, staff, { direction: 'down' });
    await call('POST', `/api/site/partners/${c.id}/move`, staff, { direction: 'up' });
    const rows = await positions('sponsor');
    expect(rows.map((row) => Number(row.split(':')[0]))).toEqual([0, 1, 2]);
  });

  it.each([
    ['the first one up', 'A', 'up'],
    ['the last one down', 'C', 'down'],
  ])('answers 200 and changes nothing when moving %s', async (_name, name, direction) => {
    const rows = await three();
    const target = name === 'A' ? rows.a : rows.c;
    const before = await state();
    const res = await call('POST', `/api/site/partners/${target.id}/move`, staff, { direction });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ items: { name: string }[] }>().items.map((item) => item.name)).toEqual([
      'A',
      'B',
      'C',
    ]);
    expect(await state()).toBe(before);
  });

  it('answers 404 for an unknown partner and 400 for a bad direction, changing nothing', async () => {
    const { a } = await three();
    const before = await state();
    await expectRefused(
      await call('POST', '/api/site/partners/0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b/move', staff, {
        direction: 'up',
      }),
      404,
      'not_found',
      before,
    );
    await expectRefused(
      await call('POST', `/api/site/partners/${a.id}/move`, staff, { direction: 'sideways' }),
      400,
      'validation_failed',
      before,
    );
  });
});

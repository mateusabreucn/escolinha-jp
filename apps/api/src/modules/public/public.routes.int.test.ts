import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { multipartForm } from '../../../test/helpers/files.js';
import { jpegWithGps } from '../../../test/helpers/images.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  events,
  foundationSettings,
  people,
  postImages,
  posts,
  postTargets,
  sitePartners,
  siteRaces,
  siteSettings,
} from '../../db/schema/index.js';

// The public read API (M9 spec M9-D6, D7, D11, §5): read-only, no session, no cookie, a short
// public cache, response schemas as allowlists, and nothing that is not public ever leaves it.

const COOKIE = 'jp_session';
// 14 Dec 2026, 12:00 in Rio Verde (UTC-3).
const NOW = new Date('2026-12-14T15:00:00.000Z');

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
const db = () => connection.db;
const f = feedbackFixtures(db, () => app, 'public-read');

/** Everything that must never reach a public answer, collected while the data is built. */
const secrets: string[] = [];
let staff: Caller;
let publicPostId: string;
let publicImageFileId: string;
let heroFileId: string;
const hidden: Record<'private' | 'deleted' | 'group' | 'poll' | 'forcedGroup', string> = {
  private: '',
  deleted: '',
  group: '',
  poll: '',
  forcedGroup: '',
};

const get = (url: string, remoteAddress = '10.0.0.1', cookie?: string) =>
  app.inject({
    method: 'GET',
    url,
    remoteAddress,
    ...(cookie ? { cookies: { [COOKIE]: cookie } } : {}),
  });

async function uploadSiteImage(purpose: 'hero' | 'about' | 'race' | 'logo'): Promise<string> {
  const form = multipartForm([
    { name: 'file', filename: 'foto.jpg', content: await jpegWithGps(), contentType: 'image/jpeg' },
    { name: 'purpose', value: purpose },
  ]);
  const res = await app.inject({
    method: 'POST',
    url: '/api/site/images',
    headers: { ...form.headers, origin: TEST_APP_URL },
    cookies: { [COOKIE]: staff.cookie },
    payload: form.payload,
  });
  expect(res.statusCode).toBe(201);
  return res.json<{ fileId: string }>().fileId;
}

async function createPost(body: Record<string, unknown>): Promise<string> {
  const res = await f.call('POST', '/api/posts', staff, {
    type: 'news',
    title: 'Notícia',
    body: 'Texto com **negrito**.',
    targets: [{ kind: 'everyone' }],
    ...body,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ id: string }>().id;
}

async function uploadPostImage(postId: string): Promise<string> {
  const form = multipartForm([
    { name: 'file', filename: 'p.jpg', content: await jpegWithGps(), contentType: 'image/jpeg' },
    { name: 'caption', value: 'Pódio da equipe' },
  ]);
  const res = await app.inject({
    method: 'PUT',
    url: `/api/posts/${postId}/images`,
    headers: { ...form.headers, origin: TEST_APP_URL },
    cookies: { [COOKIE]: staff.cookie },
    payload: form.payload,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ fileId: string }>().fileId;
}

async function setCreatedAt(postId: string, iso: string) {
  await db()
    .update(posts)
    .set({ createdAt: new Date(iso) })
    .where(eq(posts.id, postId));
}

async function insertEvent(values: Partial<typeof events.$inferInsert>): Promise<string> {
  const [row] = await db()
    .insert(events)
    .values({
      title: 'Evento',
      type: 'foundation_event',
      access: 'open',
      startsAt: new Date('2026-12-20T11:00:00Z'),
      endsAt: new Date('2026-12-20T15:00:00Z'),
      showOnWebsite: true,
      createdBy: staff.userId,
      ...values,
    })
    .returning({ id: events.id });
  return row!.id;
}

const sortedKeys = (value: unknown) => Object.keys(value as object).sort();

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-public-read-'));
  app = await buildApp({
    config: testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir }),
    db: connection.db,
    now: () => NOW,
  });
  staff = await f.caller(['management']);
  secrets.push(staff.userId);

  // Foundation: the CNPJ and the notice e-mail are not on the public list.
  const foundation = {
    id: 1,
    name: 'Fundação Escolinha JP',
    cnpj: '12.345.678/0001-90',
    address: 'Rua das Pistas, 100, Rio Verde-GO',
    phone: '(64) 3333-4444',
    email: 'contato@escolinhajp.example.org',
    noticeEmail: 'gestao-secreta@escolinhajp.example.org',
    cbatClubCode: '1234',
    cbatClubAcronym: 'EJP',
  };
  await db()
    .insert(foundationSettings)
    .values(foundation)
    .onConflictDoUpdate({ target: foundationSettings.id, set: foundation });
  secrets.push(foundation.cnpj, foundation.noticeEmail);

  heroFileId = await uploadSiteImage('hero');
  const aboutFileId = await uploadSiteImage('about');
  const settings = {
    id: 1,
    activeCircuitYear: 2027,
    heroHeadline: 'Correr é para todos',
    heroSubline: 'Atletismo social em Rio Verde',
    heroImageFileId: heroFileId,
    aboutText: 'Somos uma **fundação** com 17 anos.',
    aboutImageFileId: aboutFileId,
    aboutNumbers: [{ label: 'anos de atuação', value: '17' }],
    instagramUrl: 'https://instagram.com/escolinhajp',
    whatsapp: '64999990000',
    openingHours: 'Seg a sex, 7h às 18h',
    directionsNote: 'Ao lado do estádio',
    mapUrl: 'https://maps.google.com/?q=Rio+Verde',
    sampleContent: true,
  };
  await db()
    .insert(siteSettings)
    .values(settings)
    .onConflictDoUpdate({ target: siteSettings.id, set: settings });

  // Races: only the active year's races with a banner reach the site.
  const raceImage = await uploadSiteImage('race');
  await db()
    .insert(siteRaces)
    .values([
      {
        circuitYear: 2027,
        title: '2ª Etapa',
        raceDate: '2027-05-10',
        city: 'Rio Verde',
        imageFileId: raceImage,
        isSample: true,
      },
      {
        circuitYear: 2027,
        title: '1ª Etapa',
        raceDate: '2027-04-05',
        city: 'Rio Verde',
        place: 'Parque Municipal',
        imageFileId: await uploadSiteImage('race'),
        registrationUrl: 'https://inscricoes.example.org/1',
        note: 'Lote 1 até 20/03',
      },
      { circuitYear: 2027, title: 'Sem banner', raceDate: '2027-06-01', city: 'Jataí' },
      {
        circuitYear: 2026,
        title: 'Etapa antiga',
        raceDate: '2026-04-05',
        city: 'Rio Verde',
        imageFileId: await uploadSiteImage('race'),
      },
    ]);

  // Partners: active ones with a logo only.
  await db()
    .insert(sitePartners)
    .values([
      {
        kind: 'sponsor',
        name: 'Patrocinador Ativo',
        logoFileId: await uploadSiteImage('logo'),
        linkUrl: 'https://patrocinador.example.org',
        position: 0,
        isSample: true,
      },
      {
        kind: 'realization',
        name: 'Realizadora',
        logoFileId: await uploadSiteImage('logo'),
        position: 0,
      },
      {
        kind: 'sponsor',
        name: 'Patrocinador Inativo',
        logoFileId: await uploadSiteImage('logo'),
        position: 1,
        active: false,
      },
      { kind: 'partner', name: 'Parceiro Sem Logo', position: 0 },
    ]);

  // An athlete and a guardian: none of their data may ever reach a public answer.
  const athlete = await f.athleteCaller();
  const guardian = await f.guardianOf(athlete.athleteId);
  const [athletePerson] = await db()
    .select({ fullName: people.fullName, contactEmail: people.contactEmail })
    .from(people)
    .where(eq(people.id, athlete.personId));
  secrets.push(athletePerson!.fullName, athlete.athleteId, guardian.userId);
  if (athletePerson!.contactEmail) secrets.push(athletePerson!.contactEmail);
  const [guardianPerson] = await db()
    .select({ fullName: people.fullName })
    .from(people)
    .where(eq(people.id, guardian.personId));
  secrets.push(guardianPerson!.fullName);

  // Posts: one public news item with an image, and every kind that must stay out.
  publicPostId = await createPost({
    title: 'Equipe vence o regional',
    body: 'Nossa equipe venceu **três** provas.\n\n- 100 m\n- 200 m',
    isPublic: true,
    type: 'achievement',
  });
  const privateImageFileId = await uploadPostImage(publicPostId);
  secrets.push(privateImageFileId);
  const [image] = await db()
    .select({ publicFileId: postImages.publicFileId })
    .from(postImages)
    .where(eq(postImages.fileId, privateImageFileId));
  publicImageFileId = image?.publicFileId ?? 'missing-public-copy';
  await setCreatedAt(publicPostId, '2026-12-13T12:00:00Z');

  hidden.private = await createPost({ title: 'Aviso interno secreto', type: 'notice' });
  hidden.deleted = await createPost({ title: 'Notícia apagada', isPublic: true });
  const deleted = await f.call('DELETE', `/api/posts/${hidden.deleted}`, staff);
  expect(deleted.statusCode).toBe(204);
  const coach = await f.caller(['coach']);
  const groupId = await f.createGroup(coach);
  hidden.group = await createPost({
    title: 'Recado da turma',
    type: 'notice',
    targets: [{ kind: 'group', groupId }],
  });
  hidden.poll = await createPost({
    title: 'Enquete do uniforme',
    type: 'poll',
    body: undefined,
    pollOptions: ['Azul', 'Amarelo'],
    pollMultiple: false,
  });
  // A row forced public in the database while aimed at a group: still never public.
  hidden.forcedGroup = await createPost({
    title: 'Forçada com turma',
    type: 'notice',
    targets: [{ kind: 'group', groupId }],
  });
  await db().update(posts).set({ isPublic: true }).where(eq(posts.id, hidden.forcedGroup));
  secrets.push(
    'Aviso interno secreto',
    'Notícia apagada',
    'Recado da turma',
    'Enquete do uniforme',
    'Forçada com turma',
  );

  // Events.
  await insertEvent({
    title: 'Festival de Natal',
    startsAt: new Date('2026-12-20T11:00:00Z'),
    endsAt: new Date('2026-12-20T15:00:00Z'),
    locationText: 'Pista municipal',
    city: 'Rio Verde',
    state: 'GO',
  });
  await insertEvent({
    title: 'Treinão de hoje',
    startsAt: new Date('2026-12-14T10:00:00Z'),
    endsAt: new Date('2026-12-14T12:00:00Z'),
  });
  await insertEvent({
    title: 'Copa de três dias',
    startsAt: new Date('2027-01-08T11:00:00Z'),
    endsAt: new Date('2027-01-10T20:00:00Z'),
  });
  await insertEvent({
    title: 'Corrida de Reis',
    startsAt: new Date('2027-01-06T11:00:00Z'),
    endsAt: new Date('2027-01-06T13:00:00Z'),
  });
  await insertEvent({
    title: 'Quinto evento',
    startsAt: new Date('2027-02-01T11:00:00Z'),
    endsAt: new Date('2027-02-01T13:00:00Z'),
  });
  await insertEvent({
    title: 'Evento de ontem',
    startsAt: new Date('2026-12-13T11:00:00Z'),
    endsAt: new Date('2026-12-13T15:00:00Z'),
  });
  await insertEvent({
    title: 'Evento cancelado',
    startsAt: new Date('2026-12-21T11:00:00Z'),
    endsAt: new Date('2026-12-21T15:00:00Z'),
    cancelledAt: NOW,
    cancelledBy: staff.userId,
    cancelReason: 'Chuva',
  });
  await insertEvent({
    title: 'Evento fora do site',
    startsAt: new Date('2026-12-16T11:00:00Z'),
    endsAt: new Date('2026-12-16T15:00:00Z'),
    showOnWebsite: false,
  });
  await insertEvent({
    title: 'Convocação exclusiva',
    access: 'exclusive',
    showOnWebsite: false,
    startsAt: new Date('2026-12-15T11:00:00Z'),
    endsAt: new Date('2026-12-15T15:00:00Z'),
  });
  secrets.push(
    'Evento de ontem',
    'Evento cancelado',
    'Evento fora do site',
    'Convocação exclusiva',
  );
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

function expectPublicJson(res: LightMyRequestResponse) {
  expect(res.statusCode, res.body).toBe(200);
  expect(res.headers['content-type']).toMatch(/^application\/json/);
  expect(res.headers['cache-control']).toBe('public, max-age=60');
  expect(res.headers['set-cookie']).toBeUndefined();
}

function expectNoSecrets(res: LightMyRequestResponse) {
  for (const secret of secrets) expect(res.body, `leaked ${secret}`).not.toContain(secret);
  for (const marker of ['isSample', 'sampleContent', 'noticeEmail', 'cnpj', 'authorUserId'])
    expect(res.body).not.toContain(marker);
}

const POST_KEYS = ['body', 'day', 'id', 'images', 'title', 'type'];

describe('GET /public/site', () => {
  it('answers exactly the allowed keys at every level', async () => {
    const res = await get('/api/public/site');
    expectPublicJson(res);
    const body = res.json<{
      settings: object;
      foundation: object;
      sections: object;
      races: object[];
      partners: object[];
      news: object[];
      events: object[];
    }>();

    expect(sortedKeys(body)).toEqual([
      'events',
      'foundation',
      'news',
      'partners',
      'races',
      'sections',
      'settings',
    ]);
    expect(sortedKeys(body.settings)).toEqual([
      'aboutImageUrl',
      'aboutNumbers',
      'aboutText',
      'activeCircuitYear',
      'directionsNote',
      'heroHeadline',
      'heroImageUrl',
      'heroSubline',
      'instagramUrl',
      'mapUrl',
      'openingHours',
      'whatsapp',
    ]);
    expect(sortedKeys(body.foundation)).toEqual([
      'address',
      'cbatClubAcronym',
      'cbatClubCode',
      'email',
      'name',
      'phone',
    ]);
    expect(sortedKeys(body.sections)).toEqual(['about', 'events', 'news', 'partners', 'races']);
    expect(sortedKeys(body.races[0])).toEqual([
      'city',
      'id',
      'imageUrl',
      'note',
      'place',
      'raceDate',
      'registrationUrl',
      'status',
      'title',
    ]);
    expect(sortedKeys(body.partners[0])).toEqual(['id', 'kind', 'linkUrl', 'logoUrl', 'name']);
    expect(sortedKeys(body.news[0])).toEqual(POST_KEYS);
    expect(sortedKeys(body.events[0])).toEqual(['firstDay', 'id', 'lastDay', 'place', 'title']);
  });

  it('returns the settings, the public foundation data and the Markdown tree of "Quem somos"', async () => {
    const body = (await get('/api/public/site')).json<{
      settings: Record<string, unknown>;
      foundation: Record<string, unknown>;
      sections: Record<string, boolean>;
    }>();
    expect(body.settings).toMatchObject({
      activeCircuitYear: 2027,
      heroHeadline: 'Correr é para todos',
      heroImageUrl: `/api/public/media/${heroFileId}`,
      aboutNumbers: [{ label: 'anos de atuação', value: '17' }],
      whatsapp: '64999990000',
    });
    expect(body.settings.aboutText).toEqual({
      type: 'document',
      children: [
        {
          type: 'paragraph',
          children: [
            { type: 'text', text: 'Somos uma ' },
            { type: 'bold', children: [{ type: 'text', text: 'fundação' }] },
            { type: 'text', text: ' com 17 anos.' },
          ],
        },
      ],
    });
    expect(body.foundation).toEqual({
      name: 'Fundação Escolinha JP',
      address: 'Rua das Pistas, 100, Rio Verde-GO',
      phone: '(64) 3333-4444',
      email: 'contato@escolinhajp.example.org',
      cbatClubCode: '1234',
      cbatClubAcronym: 'EJP',
    });
    expect(body.sections).toEqual({
      races: true,
      about: true,
      partners: true,
      news: true,
      events: true,
    });
  });

  it('lists the races of the active year that have a banner, oldest first', async () => {
    const { races } = (await get('/api/public/site')).json<{
      races: { title: string; status: string; imageUrl: string; place: string | null }[];
    }>();
    expect(races.map((race) => race.title)).toEqual(['1ª Etapa', '2ª Etapa']);
    expect(races[0]).toMatchObject({ status: 'open', place: 'Parque Municipal' });
    expect(races[1]).toMatchObject({ status: 'soon' });
    for (const race of races)
      expect(race.imageUrl).toMatch(/^\/api\/public\/media\/[0-9a-f-]{36}$/);
  });

  it('lists the active partners that have a logo, in the kind order of the site', async () => {
    const { partners } = (await get('/api/public/site')).json<{
      partners: { name: string; kind: string }[];
    }>();
    expect(partners.map((p) => [p.kind, p.name])).toEqual([
      ['realization', 'Realizadora'],
      ['sponsor', 'Patrocinador Ativo'],
    ]);
  });

  it('lists the next 4 open website events whose last day has not passed', async () => {
    const { events: list } = (await get('/api/public/site')).json<{
      events: { title: string; firstDay: string; lastDay: string; place: string | null }[];
    }>();
    expect(list.map((event) => event.title)).toEqual([
      'Treinão de hoje',
      'Festival de Natal',
      'Corrida de Reis',
      'Copa de três dias',
    ]);
    expect(list[1]).toMatchObject({
      firstDay: '2026-12-20',
      lastDay: '2026-12-20',
      place: 'Pista municipal, Rio Verde, GO',
    });
    expect(list[3]).toMatchObject({ firstDay: '2027-01-08', lastDay: '2027-01-10', place: null });
  });

  it('shows the 3 newest public posts as news, the same as the first page of /public/posts', async () => {
    const site = (await get('/api/public/site')).json<{ news: { id: string }[] }>();
    const page = (await get('/api/public/posts')).json<{ items: { id: string }[] }>();
    expect(site.news.map((post) => post.id)).toEqual(page.items.slice(0, 3).map((p) => p.id));
    expect(site.news.length).toBeGreaterThan(0);
    expect(site.news.length).toBeLessThanOrEqual(3);
  });

  it('never returns a sample marker, a private post, a person or a private file', async () => {
    const res = await get('/api/public/site');
    expectNoSecrets(res);
  });

  it('answers the hidden sections empty', async () => {
    await db()
      .update(siteSettings)
      .set({
        showRaces: false,
        showAbout: false,
        showPartners: false,
        showNews: false,
        showEvents: false,
      })
      .where(eq(siteSettings.id, 1));
    try {
      const body = (await get('/api/public/site')).json<{
        settings: Record<string, unknown>;
        sections: Record<string, boolean>;
        races: unknown[];
        partners: unknown[];
        news: unknown[];
        events: unknown[];
      }>();
      expect(body.sections).toEqual({
        races: false,
        about: false,
        partners: false,
        news: false,
        events: false,
      });
      expect(body.races).toEqual([]);
      expect(body.partners).toEqual([]);
      expect(body.news).toEqual([]);
      expect(body.events).toEqual([]);
      expect(body.settings).toMatchObject({
        aboutText: null,
        aboutImageUrl: null,
        aboutNumbers: [],
        heroHeadline: 'Correr é para todos',
      });
    } finally {
      await db()
        .update(siteSettings)
        .set({
          showRaces: true,
          showAbout: true,
          showPartners: true,
          showNews: true,
          showEvents: true,
        })
        .where(eq(siteSettings.id, 1));
    }
  });

  it('never reads or refreshes a session: no cookie is set even with a fresh session cookie', async () => {
    const fresh = await f.caller(['admin']);
    const res = await get('/api/public/site', '10.0.0.2', fresh.cookie);
    expectPublicJson(res);
  });
});

describe('GET /public/posts', () => {
  it('pages the public posts 12 at a time, newest first', async () => {
    const created: string[] = [];
    for (let index = 0; index < 13; index++) {
      const id = await createPost({ title: `Notícia ${index}`, isPublic: true });
      // Spread over November so they come after the regional post and in a known order.
      await setCreatedAt(id, `2026-11-${String(index + 10).padStart(2, '0')}T12:00:00Z`);
      created.push(id);
    }
    const first = await get('/api/public/posts');
    expectPublicJson(first);
    const page1 = first.json<{ items: { id: string; day: string }[]; nextCursor: string | null }>();
    expect(sortedKeys(page1)).toEqual(['items', 'nextCursor']);
    expect(page1.items).toHaveLength(12);
    expect(page1.items[0]!.id).toBe(publicPostId);
    expect(page1.items[0]!.day).toBe('2026-12-13');
    expect(page1.items.slice(1).map((p) => p.id)).toEqual([...created].reverse().slice(0, 11));
    expect(page1.nextCursor).toEqual(expect.any(String));

    const second = await get(`/api/public/posts?cursor=${encodeURIComponent(page1.nextCursor!)}`);
    expectPublicJson(second);
    const page2 = second.json<{ items: { id: string }[]; nextCursor: string | null }>();
    expect(page2.items.map((p) => p.id)).toEqual(created.slice(0, 2).reverse());
    expect(page2.nextCursor).toBeNull();
  });

  it('answers each post with exactly the public keys and the public copy of its images', async () => {
    const { items } = (await get('/api/public/posts')).json<{
      items: Record<string, unknown>[];
    }>();
    const post = items.find((item) => item.id === publicPostId)!;
    expect(sortedKeys(post)).toEqual(POST_KEYS);
    const images = post.images as Record<string, unknown>[];
    expect(images).toHaveLength(1);
    expect(sortedKeys(images[0])).toEqual(['caption', 'url']);
    expect(images[0]).toEqual({
      url: `/api/public/media/${publicImageFileId}`,
      caption: 'Pódio da equipe',
    });
  });

  it('never lists a private, deleted, group, poll or forced post', async () => {
    const res = await get('/api/public/posts');
    const ids = res.json<{ items: { id: string }[] }>().items.map((item) => item.id);
    for (const id of Object.values(hidden)) expect(ids).not.toContain(id);
    expectNoSecrets(res);
  });

  it('answers 400 to a cursor it did not write', async () => {
    for (const cursor of ['abc', Buffer.from('{"x":1}').toString('base64url')]) {
      const res = await get(`/api/public/posts?cursor=${cursor}`);
      expect(res.statusCode).toBe(400);
      expect(errorOf(res).code).toBe('validation_failed');
    }
  });
});

describe('GET /public/posts/:id', () => {
  it('answers a public post with its body tree, day, type and image copies', async () => {
    const res = await get(`/api/public/posts/${publicPostId}`);
    expectPublicJson(res);
    const post = res.json<Record<string, unknown>>();
    expect(sortedKeys(post)).toEqual(POST_KEYS);
    expect(post).toMatchObject({
      id: publicPostId,
      type: 'achievement',
      title: 'Equipe vence o regional',
      day: '2026-12-13',
      images: [{ url: `/api/public/media/${publicImageFileId}`, caption: 'Pódio da equipe' }],
    });
    expect(post.body).toEqual({
      type: 'document',
      children: [
        {
          type: 'paragraph',
          children: [
            { type: 'text', text: 'Nossa equipe venceu ' },
            { type: 'bold', children: [{ type: 'text', text: 'três' }] },
            { type: 'text', text: ' provas.' },
          ],
        },
        {
          type: 'bulletList',
          items: [[{ type: 'text', text: '100 m' }], [{ type: 'text', text: '200 m' }]],
        },
      ],
    });
    expectNoSecrets(res);
  });

  it('answers 404, never 403, to anything that is not a public post', async () => {
    const ids = [...Object.values(hidden), '99999999-9999-4999-8999-999999999999', 'not-a-uuid'];
    for (const id of ids) {
      const res = await get(`/api/public/posts/${id}`);
      expect(res.statusCode, id).toBe(404);
      expect(res.body).not.toContain('Aviso interno');
    }
  });

  it('answers 404 with a staff session cookie too: the session is never read', async () => {
    const res = await get(`/api/public/posts/${hidden.private}`, '10.0.0.3', staff.cookie);
    expect(res.statusCode).toBe(404);
    expect(res.headers['set-cookie']).toBeUndefined();
  });
});

describe('GET /public/sitemap', () => {
  it('lists every public post with its last change and nothing else', async () => {
    const res = await get('/api/public/sitemap');
    expectPublicJson(res);
    const body = res.json<{ posts: Record<string, unknown>[] }>();
    expect(sortedKeys(body)).toEqual(['posts']);
    expect(sortedKeys(body.posts[0])).toEqual(['id', 'updatedAt']);
    const ids = body.posts.map((post) => post.id);
    expect(ids).toContain(publicPostId);
    for (const id of Object.values(hidden)) expect(ids).not.toContain(id);
    for (const post of body.posts) expect(post.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});

describe('rate limit', () => {
  it('answers 429 after 300 requests a minute from one address, across every public route', async () => {
    const address = '10.9.9.9';
    const urls = ['/api/public/site', '/api/public/posts', '/api/public/sitemap'];
    for (let index = 0; index < 300; index++) {
      const res = await get(urls[index % urls.length]!, address);
      expect(res.statusCode, `request ${index}`).not.toBe(429);
    }
    for (const url of [
      ...urls,
      `/api/public/posts/${publicPostId}`,
      `/api/public/media/${heroFileId}`,
    ]) {
      const limited = await get(url, address);
      expect(limited.statusCode, url).toBe(429);
      expect(errorOf(limited).code).toBe('rate_limited');
    }
    // Another address is not affected.
    expect((await get(`/api/public/media/${heroFileId}`, '10.9.9.10')).statusCode).toBe(200);
  });

  it('limits the media route on its own count too', async () => {
    const address = '10.9.9.11';
    for (let index = 0; index < 300; index++) {
      const res = await get(`/api/public/media/${heroFileId}`, address);
      expect(res.statusCode, `request ${index}`).toBe(200);
    }
    expect((await get(`/api/public/media/${heroFileId}`, address)).statusCode).toBe(429);
  });

  it('skips the rate limit for the internal trusted proxy CIDR while still limiting external visitors behind it', async () => {
    const proxiedApp = await buildApp({
      config: testConfig(database.url, {
        storageDriver: 'local',
        localStorageDir: storageDir,
        trustedProxyCidr: '172.18.0.0/16',
      }),
      db: connection.db,
      now: () => NOW,
    });
    try {
      // Direct internal calls from the site container (no X-Forwarded-For) are not throttled.
      for (let index = 0; index < 305; index++) {
        const res = await proxiedApp.inject({
          method: 'GET',
          url: '/api/public/site',
          remoteAddress: '172.18.0.10',
        });
        expect(res.statusCode, `internal request ${index}`).toBe(200);
      }

      // External visitor arriving through the trusted proxy is still capped at 300/min.
      for (let index = 0; index < 300; index++) {
        const res = await proxiedApp.inject({
          method: 'GET',
          url: '/api/public/site',
          remoteAddress: '172.18.0.2',
          headers: { 'x-forwarded-for': '203.0.113.5' },
        });
        expect(res.statusCode, `external request ${index}`).toBe(200);
      }
      const blocked = await proxiedApp.inject({
        method: 'GET',
        url: '/api/public/site',
        remoteAddress: '172.18.0.2',
        headers: { 'x-forwarded-for': '172.18.0.99, 203.0.113.5' },
      });
      expect(blocked.statusCode).toBe(429);
      expect(errorOf(blocked).code).toBe('rate_limited');
    } finally {
      await proxiedApp.close();
    }
  });
});

describe('no write through the public surface', () => {
  it('has no route other than GET under /public', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      const res = await app.inject({
        method,
        url: `/api/public/posts/${publicPostId}`,
        headers: { origin: TEST_APP_URL },
        remoteAddress: '10.0.0.4',
      });
      expect(res.statusCode, method).toBe(404);
    }
    const [row] = await db().select().from(posts).where(eq(posts.id, publicPostId));
    expect(row?.deletedAt).toBeNull();
    const targets = await db()
      .select()
      .from(postTargets)
      .where(eq(postTargets.postId, publicPostId));
    expect(targets).toHaveLength(1);
  });
});

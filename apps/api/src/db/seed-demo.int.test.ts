import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SITE_PARTNER_KINDS } from '@escolinha/shared';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import type { AppConfig } from '../config/env.js';
import { startTestDatabase, type TestDatabase } from '../../test/helpers/test-database.js';
import { createDb, type DbConnection } from './client.js';
import {
  files,
  foundationSettings,
  sitePartners,
  siteRaces,
  siteSettings,
} from './schema/index.js';
import { DemoSeedProductionError, runDemoSeed } from './seed-demo.js';

const FIXED_NOW = () => new Date('2026-12-14T15:00:00Z');
const NEXT_YEAR = 2027;

describe('seed-demo (M9-D22)', () => {
  let database: TestDatabase;
  let connection: DbConnection;
  let storageDir: string;
  const db = () => connection.db;

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
    storageDir = await mkdtemp(join(tmpdir(), 'escolinha-seed-demo-'));
  });

  afterAll(async () => {
    await connection.close();
    await database.stop();
    await rm(storageDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await db().delete(siteRaces);
    await db().delete(sitePartners);
    await db().delete(siteSettings);
    await db().delete(foundationSettings);
    await db().delete(files);
  });

  function seedOptions(overrides: Partial<Parameters<typeof runDemoSeed>[1]> = {}) {
    return {
      appEnv: 'development' as const,
      storageDriver: 'local' as const,
      localStorageDir: storageDir,
      r2: null,
      now: FIXED_NOW,
      ...overrides,
    };
  }

  async function snapshot() {
    return {
      foundation: await db().select().from(foundationSettings),
      settings: await db().select().from(siteSettings),
      races: await db()
        .select()
        .from(siteRaces)
        .orderBy(asc(siteRaces.raceDate), asc(siteRaces.id)),
      partners: await db()
        .select()
        .from(sitePartners)
        .orderBy(asc(sitePartners.kind), asc(sitePartners.position)),
      files: await db().select().from(files).orderBy(asc(files.id)),
    };
  }

  it('refuses to run when APP_ENV is production, unset or empty and leaves the database untouched', async () => {
    const before = await snapshot();
    const logged: string[] = [];

    const badEnvs: AppConfig['appEnv'][] = [
      'production',
      undefined as unknown as AppConfig['appEnv'],
      '' as unknown as AppConfig['appEnv'],
    ];

    for (const badEnv of badEnvs) {
      await expect(
        runDemoSeed(
          database.url,
          seedOptions({ appEnv: badEnv, log: (line) => logged.push(line) }),
        ),
      ).rejects.toThrow(DemoSeedProductionError);
    }

    expect(logged).toEqual([]);
    expect(await snapshot()).toEqual(before);
  });

  it('refuses to run with r2 when a bucket name contains prod and leaves the database untouched', async () => {
    const before = await snapshot();
    const logged: string[] = [];

    await expect(
      runDemoSeed(
        database.url,
        seedOptions({
          appEnv: 'staging',
          storageDriver: 'r2',
          r2: {
            endpoint: 'https://example.r2.cloudflarestorage.com',
            accessKeyId: 'test-ak',
            secretAccessKey: 'test-sk',
            bucket: 'escolinha-prod-files',
            publicBucket: 'escolinha-staging-public',
          },
          log: (line) => logged.push(line),
        }),
      ),
    ).rejects.toThrow(DemoSeedProductionError);

    await expect(
      runDemoSeed(
        database.url,
        seedOptions({
          appEnv: 'staging',
          storageDriver: 'r2',
          r2: {
            endpoint: 'https://example.r2.cloudflarestorage.com',
            accessKeyId: 'test-ak',
            secretAccessKey: 'test-sk',
            bucket: 'escolinha-staging-files',
            publicBucket: 'escolinha-prod-public',
          },
          log: (line) => logged.push(line),
        }),
      ),
    ).rejects.toThrow(DemoSeedProductionError);

    expect(logged).toEqual([]);
    expect(await snapshot()).toEqual(before);
  });

  it('runs in staging and prints environment and storage target before writing', async () => {
    const logged: string[] = [];
    const result = await runDemoSeed(
      database.url,
      seedOptions({ appEnv: 'staging', log: (line) => logged.push(line) }),
    );

    expect(result.racesInserted).toBe(4);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain('staging');
    expect(logged[0]).toContain(storageDir);
  });

  it('first run fills site_settings, foundation_settings, six partner groups and four races of the next circuit year', async () => {
    const result = await runDemoSeed(database.url, seedOptions());

    expect(result.racesInserted).toBe(4);
    expect(result.partnersInserted).toBeGreaterThanOrEqual(6);

    const [foundation] = await db()
      .select()
      .from(foundationSettings)
      .where(eq(foundationSettings.id, 1));
    expect(foundation?.name).toBeTruthy();
    expect(foundation).toMatchObject({
      address: 'Rua 24 esq. c/ Av. 77, nº 636, Bairro Martins, CEP 75904-105, Rio Verde - GO',
      phone: '(64) 99273-7883',
      email: 'escolinhadeatletismojp@gmail.com',
    });

    const [settings] = await db().select().from(siteSettings).where(eq(siteSettings.id, 1));
    expect(settings).toBeDefined();
    expect(settings!.activeCircuitYear).toBe(NEXT_YEAR);
    expect(settings!.heroHeadline).toBeTruthy();
    expect(settings!.heroSubline).toBeTruthy();
    expect(settings!.heroImageFileId).toBeTruthy();
    expect(settings!.aboutText).toContain('17 anos de atuação');
    expect(settings!.aboutImageFileId).toBeTruthy();
    expect(settings!.aboutNumbers).toEqual([
      { value: '4', label: 'etapas no Circuito de Corridas de Rua' },
    ]);
    expect(settings!.instagramUrl).toBe('https://www.instagram.com/escolinhajp/');
    expect(settings!.whatsapp).toMatch(/^\d{10,15}$/);
    expect(settings!.openingHours).toBeTruthy();
    expect(settings!.mapUrl).toMatch(/^https:\/\//);

    const races = await db().select().from(siteRaces).orderBy(asc(siteRaces.raceDate));
    expect(races).toHaveLength(4);
    expect(races.every((r) => r.circuitYear === NEXT_YEAR)).toBe(true);
    expect(races.every((r) => r.imageFileId !== null)).toBe(true);
    expect(races[0]?.registrationUrl).toMatch(/^https:\/\//);

    const partners = await db()
      .select()
      .from(sitePartners)
      .orderBy(asc(sitePartners.kind), asc(sitePartners.position));
    const kinds = new Set(partners.map((p) => p.kind));
    for (const kind of SITE_PARTNER_KINDS) {
      expect(kinds.has(kind)).toBe(true);
    }
    expect(partners.every((p) => p.logoFileId !== null && p.active)).toBe(true);

    const storedFiles = await db().select().from(files);
    expect(storedFiles).toHaveLength(2 + races.length + partners.length);
    expect(
      storedFiles.every((f) => f.kind === 'site_image' && f.isPublic && f.uploadedBy === null),
    ).toBe(true);
  });

  it('sets sample markers on invented items and leaves real items unmarked', async () => {
    await runDemoSeed(database.url, seedOptions());

    const [settings] = await db().select().from(siteSettings).where(eq(siteSettings.id, 1));
    expect(settings?.sampleContent).toBe(true);

    const races = await db().select().from(siteRaces);
    expect(races).toHaveLength(4);
    expect(races.every((r) => r.isSample === true)).toBe(true);

    const partners = await db().select().from(sitePartners);
    const realPartners = partners.filter((p) => p.kind !== 'partner');
    const samplePartners = partners.filter((p) => p.kind === 'partner');
    expect(realPartners.length).toBeGreaterThanOrEqual(11);
    expect(realPartners.every((p) => p.isSample === false)).toBe(true);
    expect(samplePartners.length).toBeGreaterThanOrEqual(1);
    expect(samplePartners.every((p) => p.isSample === true)).toBe(true);
  });

  it('is idempotent: a second run changes nothing', async () => {
    await runDemoSeed(database.url, seedOptions());
    const before = await snapshot();

    const second = await runDemoSeed(database.url, seedOptions());

    expect(second.racesInserted).toBe(0);
    expect(second.partnersInserted).toBe(0);
    expect(second.settingsUpdated).toBe(false);
    expect(second.foundationUpdated).toBe(false);
    expect(await snapshot()).toEqual(before);
  });

  it('preserves typed values and never overwrites management edits', async () => {
    await db().insert(foundationSettings).values({
      id: 1,
      name: 'Fundação Editada',
      phone: '(64) 99999-0000',
    });
    await db().insert(siteSettings).values({
      id: 1,
      activeCircuitYear: 2028,
      heroHeadline: 'Título digitado pela gestão',
      aboutText: 'Texto próprio da gestão.',
      instagramUrl: 'https://www.instagram.com/custom/',
      sampleContent: false,
    });
    await db().insert(siteRaces).values({
      circuitYear: 2028,
      title: 'Etapa própria',
      raceDate: '2028-05-10',
      city: 'Rio Verde',
      isSample: false,
    });
    await db().insert(sitePartners).values({
      kind: 'sponsor',
      name: 'Patrocinador Próprio',
      position: 0,
      active: true,
      isSample: false,
    });

    await runDemoSeed(database.url, seedOptions());

    const [foundation] = await db()
      .select()
      .from(foundationSettings)
      .where(eq(foundationSettings.id, 1));
    expect(foundation?.name).toBe('Fundação Editada');
    expect(foundation?.phone).toBe('(64) 99999-0000');
    expect(foundation?.address).toBe(
      'Rua 24 esq. c/ Av. 77, nº 636, Bairro Martins, CEP 75904-105, Rio Verde - GO',
    );
    expect(foundation?.email).toBe('escolinhadeatletismojp@gmail.com');

    const [settings] = await db().select().from(siteSettings).where(eq(siteSettings.id, 1));
    expect(settings?.activeCircuitYear).toBe(2028);
    expect(settings?.heroHeadline).toBe('Título digitado pela gestão');
    expect(settings?.aboutText).toBe('Texto próprio da gestão.');
    expect(settings?.instagramUrl).toBe('https://www.instagram.com/custom/');
    // Empty fields were filled from demo data, so sampleContent becomes true.
    expect(settings?.heroSubline).toBeTruthy();
    expect(settings?.sampleContent).toBe(true);

    // Existing races and sponsor group were not overwritten or duplicated.
    const races = await db().select().from(siteRaces);
    expect(races).toHaveLength(1);
    expect(races[0]?.title).toBe('Etapa própria');

    const sponsors = await db().select().from(sitePartners).where(eq(sitePartners.kind, 'sponsor'));
    expect(sponsors).toHaveLength(1);
    expect(sponsors[0]?.name).toBe('Patrocinador Próprio');
  });

  it('keeps sample_content false when only real current-site fields were missing', async () => {
    // First seed once to get valid public image file ids, then replace settings with management-owned values
    // leaving only real fields (aboutText, instagramUrl, whatsapp) blank.
    await runDemoSeed(database.url, seedOptions());
    const [seeded] = await db().select().from(siteSettings).where(eq(siteSettings.id, 1));
    await db()
      .update(siteSettings)
      .set({
        heroHeadline: 'Título próprio',
        heroSubline: 'Subtítulo próprio',
        heroImageFileId: seeded!.heroImageFileId,
        aboutText: null,
        aboutImageFileId: seeded!.aboutImageFileId,
        aboutNumbers: [{ value: '20', label: 'anos de história' }],
        instagramUrl: null,
        whatsapp: null,
        openingHours: 'Segunda a sexta, 8h às 17h',
        directionsNote: 'Ao lado da praça',
        mapUrl: 'https://maps.google.com/?q=Rio+Verde',
        sampleContent: false,
      })
      .where(eq(siteSettings.id, 1));

    await runDemoSeed(database.url, seedOptions());

    const [after] = await db().select().from(siteSettings).where(eq(siteSettings.id, 1));
    expect(after?.aboutText).toContain('17 anos de atuação');
    expect(after?.instagramUrl).toBe('https://www.instagram.com/escolinhajp/');
    expect(after?.whatsapp).toBe('5564992737883');
    expect(after?.sampleContent).toBe(false);
  });

  it('public API (GET /api/public/site) returns demo races and partners without sample markers and streams their images', async () => {
    await runDemoSeed(database.url, seedOptions());

    const config: AppConfig = {
      appEnv: 'test',
      host: '127.0.0.1',
      port: 0,
      databaseUrl: database.url,
      logLevel: 'fatal',
      appVersion: '0.1.0',
      commit: 'test',
      trustedProxyCidr: null,
      appUrl: 'http://localhost:5173',
      emailDriver: 'log',
      resendApiKey: null,
      emailFrom: null,
      emailAllowlist: [],
      bootstrapAdminEmail: null,
      bootstrapAdminName: 'Administrador',
      storageDriver: 'local',
      localStorageDir: storageDir,
      r2: null,
      schedulerEnabled: false,
      siteRevalidate: null,
    };
    const app = await buildApp({
      config,
      db: db(),
      now: FIXED_NOW,
    });

    try {
      const response = await app.inject({ method: 'GET', url: '/api/public/site' });
      expect(response.statusCode).toBe(200);
      const rawJson = response.body;
      expect(rawJson).not.toContain('isSample');
      expect(rawJson).not.toContain('is_sample');
      expect(rawJson).not.toContain('sampleContent');
      expect(rawJson).not.toContain('sample_content');

      const body = response.json<{
        settings: { activeCircuitYear: number; heroImageUrl: string; aboutImageUrl: string };
        foundation: { address: string; phone: string; email: string };
        races: { id: string; title: string; imageUrl: string; registrationUrl: string | null }[];
        partners: { id: string; kind: string; name: string; logoUrl: string }[];
      }>();
      expect(body.settings.activeCircuitYear).toBe(NEXT_YEAR);
      expect(body.foundation.phone).toBe('(64) 99273-7883');
      expect(body.races).toHaveLength(4);
      expect(body.races[0]?.registrationUrl).toMatch(/^https:\/\//);
      expect(body.partners.length).toBeGreaterThanOrEqual(12);

      // Verify media streaming works for hero, a race banner and a partner logo.
      for (const mediaUrl of [
        body.settings.heroImageUrl,
        body.races[0]!.imageUrl,
        body.partners[0]!.logoUrl,
      ]) {
        const mediaRes = await app.inject({ method: 'GET', url: mediaUrl });
        expect(mediaRes.statusCode).toBe(200);
        expect(mediaRes.headers['content-type']).toMatch(/^image\/(jpeg|png|webp)$/);
        expect(mediaRes.rawPayload.length).toBeGreaterThan(100);
      }
    } finally {
      await app.close();
    }
  });
});

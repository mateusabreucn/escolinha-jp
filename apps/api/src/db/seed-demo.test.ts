import { access, readFile } from 'node:fs/promises';
import sharp from 'sharp';
import {
  SITE_PARTNER_KINDS,
  sitePartnerProblem,
  siteRaceProblem,
  siteSettingsProblem,
} from '@escolinha/shared';
import { describe, expect, it } from 'vitest';
import {
  assertNotProduction,
  assertSafeDemoSeedTarget,
  DEMO_FOUNDATION,
  DEMO_PARTNERS,
  DEMO_SITE_SETTINGS,
  demoRacesForYear,
  DemoSeedProductionError,
  formatDemoSeedTarget,
  resolveDemoAssetPath,
} from './seed-demo.js';

describe('seed-demo: guards and manifest', () => {
  it('allows only explicit development, test or staging APP_ENV and refuses unset, empty, production or unknown values', () => {
    expect(() => assertNotProduction('development')).not.toThrow();
    expect(() => assertNotProduction('test')).not.toThrow();
    expect(() => assertNotProduction('staging')).not.toThrow();

    for (const bad of [undefined, '', '   ', 'production', 'prod', 'STAGING', 'preview']) {
      expect(() => assertNotProduction(bad)).toThrow(DemoSeedProductionError);
    }
  });

  it('refuses r2 runs when either files bucket or public bucket contains prod', () => {
    const baseR2 = {
      endpoint: 'https://example.r2.cloudflarestorage.com',
      accessKeyId: 'ak-secret-value',
      secretAccessKey: 'sk-secret-value',
      bucket: 'escolinha-staging-files',
      publicBucket: 'escolinha-staging-public',
    };

    expect(() =>
      assertSafeDemoSeedTarget({
        appEnv: 'staging',
        storageDriver: 'r2',
        r2: baseR2,
      }),
    ).not.toThrow();

    for (const prodFilesBucket of [
      'escolinha-prod-files',
      'escolinha-production-files',
      'escolinha-PROD-files',
    ]) {
      expect(() =>
        assertSafeDemoSeedTarget({
          appEnv: 'staging',
          storageDriver: 'r2',
          r2: { ...baseR2, bucket: prodFilesBucket },
        }),
      ).toThrow(DemoSeedProductionError);
    }

    for (const prodPublicBucket of [
      'escolinha-prod-public',
      'escolinha-production-public',
      'escolinha-PROD-public',
    ]) {
      expect(() =>
        assertSafeDemoSeedTarget({
          appEnv: 'staging',
          storageDriver: 'r2',
          r2: { ...baseR2, publicBucket: prodPublicBucket },
        }),
      ).toThrow(DemoSeedProductionError);
    }
  });

  it('formats the target banner with environment and bucket/dir without leaking secrets', () => {
    const r2Line = formatDemoSeedTarget({
      appEnv: 'staging',
      storageDriver: 'r2',
      localStorageDir: '.data/files',
      r2: {
        endpoint: 'https://example.r2.cloudflarestorage.com',
        accessKeyId: 'ak-super-secret',
        secretAccessKey: 'sk-super-secret',
        bucket: 'escolinha-staging-files',
        publicBucket: 'escolinha-staging-public',
      },
    });
    expect(r2Line).toContain('staging');
    expect(r2Line).toContain('escolinha-staging-files');
    expect(r2Line).toContain('escolinha-staging-public');
    expect(r2Line).not.toContain('ak-super-secret');
    expect(r2Line).not.toContain('sk-super-secret');

    const localLine = formatDemoSeedTarget({
      appEnv: 'development',
      storageDriver: 'local',
      localStorageDir: '/tmp/escolinha-files',
      r2: null,
    });
    expect(localLine).toContain('development');
    expect(localLine).toContain('/tmp/escolinha-files');
  });

  it('uses real Quem somos text, valid Brazilian Portuguese copy, no lorem ipsum, no em-dash, and respects all site limits', () => {
    expect(DEMO_SITE_SETTINGS.aboutText).toContain('A Escolinha de Atletismo e Fundação Social JP');
    expect(DEMO_SITE_SETTINGS.aboutText).toContain('17 anos de atuação');
    expect(
      siteSettingsProblem({
        heroHeadline: DEMO_SITE_SETTINGS.heroHeadline,
        heroSubline: DEMO_SITE_SETTINGS.heroSubline,
        aboutText: DEMO_SITE_SETTINGS.aboutText,
        aboutNumbers: DEMO_SITE_SETTINGS.aboutNumbers,
        instagramUrl: DEMO_SITE_SETTINGS.instagramUrl,
        openingHours: DEMO_SITE_SETTINGS.openingHours,
        directionsNote: DEMO_SITE_SETTINGS.directionsNote,
        mapUrl: DEMO_SITE_SETTINGS.mapUrl,
      }),
    ).toBeNull();
    expect(DEMO_SITE_SETTINGS.whatsapp).toMatch(/^\d{10,15}$/);

    const races = demoRacesForYear(2027);
    expect(races).toHaveLength(4);
    expect(races[0]?.registrationUrl).toMatch(/^https:\/\//);
    for (const race of races) {
      expect(
        siteRaceProblem({
          title: race.title,
          city: race.city,
          place: race.place,
          note: race.note,
          registrationUrl: race.registrationUrl,
        }),
      ).toBeNull();
    }

    const kinds = new Set(DEMO_PARTNERS.map((p) => p.kind));
    for (const kind of SITE_PARTNER_KINDS) {
      expect(kinds.has(kind)).toBe(true);
    }
    for (const partner of DEMO_PARTNERS) {
      expect(
        sitePartnerProblem({
          name: partner.name,
          linkUrl: partner.linkUrl,
        }),
      ).toBeNull();
    }

    const allCopy = [
      DEMO_FOUNDATION.name,
      DEMO_FOUNDATION.address,
      DEMO_FOUNDATION.phone,
      DEMO_FOUNDATION.email,
      DEMO_SITE_SETTINGS.heroHeadline,
      DEMO_SITE_SETTINGS.heroSubline,
      DEMO_SITE_SETTINGS.aboutText,
      ...DEMO_SITE_SETTINGS.aboutNumbers.flatMap((n) => [n.value, n.label]),
      DEMO_SITE_SETTINGS.openingHours,
      DEMO_SITE_SETTINGS.directionsNote,
      ...races.flatMap((r) => [r.title, r.city, r.place ?? '', r.note ?? '']),
      ...DEMO_PARTNERS.map((p) => p.name),
    ];
    for (const text of allCopy) {
      expect(text.toLowerCase()).not.toContain('lorem');
      expect(text.toLowerCase()).not.toContain('ipsum');
      expect(text).not.toContain('—');
    }
  });

  it('claims only numbers that the current site proves, and never turns "17 anos" into one', () => {
    expect(DEMO_SITE_SETTINGS.aboutNumbers).toEqual([
      { value: '4', label: 'etapas no Circuito de Corridas de Rua' },
    ]);
    expect(DEMO_SITE_SETTINGS.heroSubline).not.toMatch(/\d/);
    for (const race of demoRacesForYear(2027)) {
      expect(race.note ?? '').not.toMatch(/\d/);
    }
  });

  it('names the partners as their own logos do', () => {
    const nameOf = (asset: string) =>
      DEMO_PARTNERS.find((partner) => partner.logoAsset === `partners/${asset}`)?.name;
    expect(nameOf('sponsor-med.jpg')).toBe('MedPrev');
    expect(nameOf('sponsor-diniz.jpg')).toBe('Óticas Diniz');
    expect(nameOf('sponsor-bons-tempos.png')).toBe('Hotel Bons Tempos');
    expect(nameOf('sponsor-acailand.png')).toBe('Açaíland');
    expect(nameOf('timing-crono.png')).toBe('Crono Club');
    expect(nameOf('insurance-brasil.jpg')).toBe('Brasil Rio Corretora de Seguros');
  });

  it('uses the real photos of the current site, in their own sizes, with no metadata', async () => {
    const sizes: Record<string, [number, number]> = {
      [DEMO_SITE_SETTINGS.heroImageAsset]: [1600, 744],
      [DEMO_SITE_SETTINGS.aboutImageAsset]: [800, 415],
      'races/etapa-1.jpg': [545, 235],
      'races/etapa-2.jpg': [1600, 520],
      'races/etapa-3.jpg': [1600, 686],
      'races/etapa-4.jpg': [420, 235],
    };
    expect(demoRacesForYear(2027).map((race) => race.imageAsset)).toEqual([
      'races/etapa-1.jpg',
      'races/etapa-2.jpg',
      'races/etapa-3.jpg',
      'races/etapa-4.jpg',
    ]);
    for (const [asset, [width, height]] of Object.entries(sizes)) {
      const meta = await sharp(await readFile(resolveDemoAssetPath(asset))).metadata();
      expect({ asset, width: meta.width, height: meta.height, exif: meta.exif }).toEqual({
        asset,
        width,
        height,
        exif: undefined,
      });
    }
  });

  it('every asset referenced in the manifest exists on disk', async () => {
    const assetPaths = [
      DEMO_SITE_SETTINGS.heroImageAsset,
      DEMO_SITE_SETTINGS.aboutImageAsset,
      ...demoRacesForYear(2027).map((r) => r.imageAsset),
      ...DEMO_PARTNERS.map((p) => p.logoAsset),
    ];
    for (const relativePath of assetPaths) {
      await expect(access(resolveDemoAssetPath(relativePath))).resolves.toBeUndefined();
    }
  });
});

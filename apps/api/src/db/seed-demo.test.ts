import { access } from 'node:fs/promises';
import {
  SITE_PARTNER_KINDS,
  sitePartnerProblem,
  siteRaceProblem,
  siteSettingsProblem,
} from '@escolinha/shared';
import { describe, expect, it } from 'vitest';
import {
  assertNotProduction,
  DEMO_FOUNDATION,
  DEMO_PARTNERS,
  DEMO_SITE_SETTINGS,
  demoRacesForYear,
  DemoSeedProductionError,
  resolveDemoAssetPath,
} from './seed-demo.js';

describe('seed-demo: guards and manifest', () => {
  it('refuses to run when APP_ENV is production', () => {
    expect(() => assertNotProduction('production')).toThrow(DemoSeedProductionError);
    expect(() => assertNotProduction('development')).not.toThrow();
    expect(() => assertNotProduction('staging')).not.toThrow();
    expect(() => assertNotProduction('test')).not.toThrow();
  });

  it('uses real Quem somos text, valid Brazilian Portuguese copy, no lorem ipsum, no em-dash, and respects all site limits', () => {
    expect(DEMO_SITE_SETTINGS.aboutText).toContain('A Escolinha de Atletismo e Fundação Social JP');
    expect(DEMO_SITE_SETTINGS.aboutText).toContain('17 anos de atuação');
    expect(DEMO_SITE_SETTINGS.aboutNumbers).toHaveLength(4);
    expect(DEMO_SITE_SETTINGS.aboutNumbers.some((n) => n.label.includes('anos'))).toBe(true);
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

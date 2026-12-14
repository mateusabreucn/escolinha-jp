import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { SITE_PARTNER_KINDS } from '@escolinha/shared';
import { count, eq } from 'drizzle-orm';
import { loadConfig, type AppConfig } from '../config/env.js';
import { localYear } from '../lib/rio-verde-date.js';
import type { PublicImagePurpose } from '../modules/files/files.images.js';
import {
  createPublicImagesService,
  type PublicImagesService,
} from '../modules/files/files.public.js';
import { createPublicStorageDriver, createStorageDriver } from '../modules/files/files.storage.js';
import type { StoredFile } from '../modules/files/files.service.js';
import { createDb } from './client.js';
import { foundationSettings, sitePartners, siteRaces, siteSettings } from './schema/index.js';
import {
  DEMO_FOUNDATION,
  DEMO_PARTNERS,
  DEMO_SITE_SETTINGS,
  demoRacesForYear,
  resolveDemoAssetPath,
} from './seed-demo.assets.js';

export {
  DEMO_FOUNDATION,
  DEMO_PARTNERS,
  DEMO_SITE_SETTINGS,
  demoRacesForYear,
  resolveDemoAssetPath,
};

const ALLOWED_DEMO_SEED_ENVS = new Set(['development', 'test', 'staging']);

export class DemoSeedProductionError extends Error {
  constructor(
    message = 'Refusing to run db:seed:demo: APP_ENV must be explicitly set to development, test or staging.',
  ) {
    super(message);
    this.name = 'DemoSeedProductionError';
  }
}

export function assertNotProduction(appEnv: string | undefined): void {
  if (appEnv === undefined || !ALLOWED_DEMO_SEED_ENVS.has(appEnv)) {
    const shown = appEnv === undefined || appEnv.trim() === '' ? '(unset)' : appEnv;
    throw new DemoSeedProductionError(
      `Refusing to run db:seed:demo: APP_ENV must be explicitly set to development, test or staging (got ${shown}).`,
    );
  }
}

export function assertSafeDemoSeedTarget(options: {
  appEnv: string | undefined;
  storageDriver: AppConfig['storageDriver'];
  r2: AppConfig['r2'];
}): void {
  assertNotProduction(options.appEnv);

  if (options.storageDriver === 'r2' && options.r2 !== null) {
    if (options.r2.bucket.toLowerCase().includes('prod')) {
      throw new DemoSeedProductionError(
        `Refusing to run db:seed:demo: R2_FILES_BUCKET "${options.r2.bucket}" contains "prod".`,
      );
    }
    if (options.r2.publicBucket.toLowerCase().includes('prod')) {
      throw new DemoSeedProductionError(
        `Refusing to run db:seed:demo: R2_PUBLIC_BUCKET "${options.r2.publicBucket}" contains "prod".`,
      );
    }
  }
}

export function formatDemoSeedTarget(options: {
  appEnv: AppConfig['appEnv'];
  storageDriver: AppConfig['storageDriver'];
  localStorageDir: AppConfig['localStorageDir'];
  r2: AppConfig['r2'];
}): string {
  if (options.storageDriver === 'r2' && options.r2 !== null) {
    return `seed:demo: target APP_ENV=${options.appEnv}, storage=r2 (files=${options.r2.bucket}, public=${options.r2.publicBucket})`;
  }
  return `seed:demo: target APP_ENV=${options.appEnv}, storage=local (dir=${options.localStorageDir})`;
}

export interface DemoSeedOptions {
  appEnv: AppConfig['appEnv'];
  storageDriver: AppConfig['storageDriver'];
  localStorageDir: AppConfig['localStorageDir'];
  r2: AppConfig['r2'];
  /** Clock override for deterministic tests; defaults to the current wall clock. */
  now?: () => Date;
  /** Line logger for pre-write target announcement; defaults to stdout. */
  log?: (line: string) => void;
}

export interface DemoSeedResult {
  foundationUpdated: boolean;
  settingsUpdated: boolean;
  racesInserted: number;
  partnersInserted: number;
  imagesStored: number;
}

const isBlank = (value: string | null | undefined): boolean =>
  value === null || value === undefined || value.trim() === '';

/**
 * Idempotent demo seed for the public site (M9-D22).
 *
 * Allows only explicit `APP_ENV` in `development`, `test` or `staging`, refuses production-looking
 * R2 bucket names, and prints the target environment and storage before writing. Fills only empty
 * fields and empty collections, processes every image through the M9-2 public image pipeline
 * (`files.public.ts`), and marks invented demo content with `sample_content` / `is_sample` while
 * leaving real items unmarked.
 */
export async function runDemoSeed(
  databaseUrl: string,
  options: DemoSeedOptions,
): Promise<DemoSeedResult> {
  assertSafeDemoSeedTarget(options);

  const log =
    options.log ??
    ((line: string) => {
      process.stdout.write(`${line}\n`);
    });
  log(formatDemoSeedTarget(options));

  const now = options.now ?? (() => new Date());
  const currentYear = localYear(now());
  const nextYear = currentYear + 1;

  const connection = createDb(databaseUrl);
  const privateStorage = createStorageDriver(options);
  const publicStorage = createPublicStorageDriver(options);
  const publicImages: PublicImagesService = createPublicImagesService({
    db: connection.db,
    privateStorage,
    publicStorage,
  });

  const uploaded: StoredFile[] = [];

  async function storeDemoAsset(
    tx: Parameters<PublicImagesService['storePublicImage']>[0],
    relativePath: string,
    purpose: PublicImagePurpose,
  ): Promise<string> {
    const bytes = await readFile(resolveDemoAssetPath(relativePath));
    const stored = await publicImages.storePublicImage(tx, {
      bytes,
      purpose,
      uploadedBy: null,
    });
    uploaded.push(stored);
    return stored.id;
  }

  try {
    return await connection.db.transaction(async (tx) => {
      // 1. Foundation settings: fill only missing fields.
      let foundationUpdated = false;
      const [existingFoundation] = await tx
        .select()
        .from(foundationSettings)
        .where(eq(foundationSettings.id, 1))
        .limit(1);

      if (!existingFoundation) {
        await tx.insert(foundationSettings).values({
          id: 1,
          name: DEMO_FOUNDATION.name,
          address: DEMO_FOUNDATION.address,
          phone: DEMO_FOUNDATION.phone,
          email: DEMO_FOUNDATION.email,
        });
        foundationUpdated = true;
      } else {
        const patch: Partial<typeof foundationSettings.$inferInsert> = {};
        if (isBlank(existingFoundation.name)) patch.name = DEMO_FOUNDATION.name;
        if (isBlank(existingFoundation.address)) patch.address = DEMO_FOUNDATION.address;
        if (isBlank(existingFoundation.phone)) patch.phone = DEMO_FOUNDATION.phone;
        if (isBlank(existingFoundation.email)) patch.email = DEMO_FOUNDATION.email;
        if (Object.keys(patch).length > 0) {
          await tx.update(foundationSettings).set(patch).where(eq(foundationSettings.id, 1));
          foundationUpdated = true;
        }
      }

      // 2. Races: seed the four races of the next circuit year only when the table is empty.
      const [raceCountRow] = await tx.select({ n: count() }).from(siteRaces);
      const existingRaceCount = raceCountRow?.n ?? 0;
      let racesInserted = 0;

      if (existingRaceCount === 0) {
        const races = demoRacesForYear(nextYear);
        for (const race of races) {
          const imageFileId = await storeDemoAsset(tx, race.imageAsset, 'race');
          await tx.insert(siteRaces).values({
            circuitYear: race.circuitYear,
            title: race.title,
            raceDate: race.raceDate,
            city: race.city,
            place: race.place,
            imageFileId,
            registrationUrl: race.registrationUrl,
            note: race.note,
            isSample: race.isSample,
          });
          racesInserted += 1;
        }
      }

      // 3. Site settings: fill only empty fields; mark sample_content when any sample text/photo is filled.
      let settingsUpdated = false;
      const [existingSettings] = await tx
        .select()
        .from(siteSettings)
        .where(eq(siteSettings.id, 1))
        .limit(1);

      if (!existingSettings) {
        const heroImageFileId = await storeDemoAsset(tx, DEMO_SITE_SETTINGS.heroImageAsset, 'hero');
        const aboutImageFileId = await storeDemoAsset(
          tx,
          DEMO_SITE_SETTINGS.aboutImageAsset,
          'about',
        );
        await tx.insert(siteSettings).values({
          id: 1,
          activeCircuitYear: nextYear,
          heroHeadline: DEMO_SITE_SETTINGS.heroHeadline,
          heroSubline: DEMO_SITE_SETTINGS.heroSubline,
          heroImageFileId,
          aboutText: DEMO_SITE_SETTINGS.aboutText,
          aboutImageFileId,
          aboutNumbers: DEMO_SITE_SETTINGS.aboutNumbers,
          instagramUrl: DEMO_SITE_SETTINGS.instagramUrl,
          whatsapp: DEMO_SITE_SETTINGS.whatsapp,
          openingHours: DEMO_SITE_SETTINGS.openingHours,
          directionsNote: DEMO_SITE_SETTINGS.directionsNote,
          mapUrl: DEMO_SITE_SETTINGS.mapUrl,
          sampleContent: true,
        });
        settingsUpdated = true;
      } else {
        const patch: Partial<typeof siteSettings.$inferInsert> = {};
        let filledSampleContent = false;

        if (existingRaceCount === 0 && existingSettings.activeCircuitYear === currentYear) {
          patch.activeCircuitYear = nextYear;
        }
        if (isBlank(existingSettings.heroHeadline)) {
          patch.heroHeadline = DEMO_SITE_SETTINGS.heroHeadline;
          filledSampleContent = true;
        }
        if (isBlank(existingSettings.heroSubline)) {
          patch.heroSubline = DEMO_SITE_SETTINGS.heroSubline;
          filledSampleContent = true;
        }
        if (existingSettings.heroImageFileId === null) {
          patch.heroImageFileId = await storeDemoAsset(
            tx,
            DEMO_SITE_SETTINGS.heroImageAsset,
            'hero',
          );
          filledSampleContent = true;
        }
        if (isBlank(existingSettings.aboutText)) {
          patch.aboutText = DEMO_SITE_SETTINGS.aboutText;
        }
        if (existingSettings.aboutImageFileId === null) {
          patch.aboutImageFileId = await storeDemoAsset(
            tx,
            DEMO_SITE_SETTINGS.aboutImageAsset,
            'about',
          );
          filledSampleContent = true;
        }
        if (existingSettings.aboutNumbers.length === 0) {
          patch.aboutNumbers = DEMO_SITE_SETTINGS.aboutNumbers;
          filledSampleContent = true;
        }
        if (isBlank(existingSettings.instagramUrl)) {
          patch.instagramUrl = DEMO_SITE_SETTINGS.instagramUrl;
        }
        if (isBlank(existingSettings.whatsapp)) {
          patch.whatsapp = DEMO_SITE_SETTINGS.whatsapp;
        }
        if (isBlank(existingSettings.openingHours)) {
          patch.openingHours = DEMO_SITE_SETTINGS.openingHours;
          filledSampleContent = true;
        }
        if (isBlank(existingSettings.directionsNote)) {
          patch.directionsNote = DEMO_SITE_SETTINGS.directionsNote;
          filledSampleContent = true;
        }
        if (isBlank(existingSettings.mapUrl)) {
          patch.mapUrl = DEMO_SITE_SETTINGS.mapUrl;
          filledSampleContent = true;
        }
        if (filledSampleContent) {
          patch.sampleContent = true;
        }

        if (Object.keys(patch).length > 0) {
          await tx.update(siteSettings).set(patch).where(eq(siteSettings.id, 1));
          settingsUpdated = true;
        }
      }

      // 4. Partners: fill each of the six groups only when that group is still empty.
      let partnersInserted = 0;
      for (const kind of SITE_PARTNER_KINDS) {
        const [kindCountRow] = await tx
          .select({ n: count() })
          .from(sitePartners)
          .where(eq(sitePartners.kind, kind));
        if ((kindCountRow?.n ?? 0) > 0) continue;

        const entries = DEMO_PARTNERS.filter((partner) => partner.kind === kind);
        for (let position = 0; position < entries.length; position += 1) {
          const entry = entries[position]!;
          const logoFileId = await storeDemoAsset(tx, entry.logoAsset, 'logo');
          await tx.insert(sitePartners).values({
            kind: entry.kind,
            name: entry.name,
            logoFileId,
            linkUrl: entry.linkUrl,
            position,
            active: true,
            isSample: entry.isSample,
          });
          partnersInserted += 1;
        }
      }

      return {
        foundationUpdated,
        settingsUpdated,
        racesInserted,
        partnersInserted,
        imagesStored: uploaded.length,
      };
    });
  } catch (error) {
    // Discard any objects written to public storage before the transaction rolled back.
    await Promise.allSettled(uploaded.map((file) => publicImages.discardPublicUpload(file)));
    throw error;
  } finally {
    await connection.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    assertNotProduction(process.env.APP_ENV);
    const config = loadConfig(process.env);
    const result = await runDemoSeed(config.databaseUrl, {
      appEnv: config.appEnv,
      storageDriver: config.storageDriver,
      localStorageDir: config.localStorageDir,
      r2: config.r2,
    });
    process.stdout.write(
      `seed:demo: done (foundation=${result.foundationUpdated ? 'updated' : 'unchanged'}, settings=${result.settingsUpdated ? 'updated' : 'unchanged'}, races=${result.racesInserted}, partners=${result.partnersInserted}, images=${result.imagesStored})\n`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`seed:demo: ${message}\n`);
    process.exitCode = 1;
  }
}

import {
  localYear,
  siteSettingsProblem,
  type Actor,
  type SiteSettingsUpdate,
} from '@escolinha/shared';
import { recordAudit } from '../audit/audit.service.js';
import { lockSettings, updateSettings, type SiteSettingsRow } from './site.repository.js';
import type { SiteSettingsDto } from './site.schemas.js';
import {
  assertPublicImages,
  auditFields,
  iso,
  mediaUrl,
  patchText,
  requireSiteManage,
  siteProblemError,
  type RequestMeta,
  type SiteDeps,
} from './site.support.js';

export function toSettingsDto(row: SiteSettingsRow): SiteSettingsDto {
  return {
    activeCircuitYear: row.activeCircuitYear,
    heroHeadline: row.heroHeadline,
    heroSubline: row.heroSubline,
    heroImageFileId: row.heroImageFileId,
    heroImageUrl: mediaUrl(row.heroImageFileId),
    aboutText: row.aboutText,
    aboutImageFileId: row.aboutImageFileId,
    aboutImageUrl: mediaUrl(row.aboutImageFileId),
    aboutNumbers: row.aboutNumbers,
    instagramUrl: row.instagramUrl,
    whatsapp: row.whatsapp,
    openingHours: row.openingHours,
    directionsNote: row.directionsNote,
    mapUrl: row.mapUrl,
    showRaces: row.showRaces,
    showAbout: row.showAbout,
    showPartners: row.showPartners,
    showNews: row.showNews,
    showEvents: row.showEvents,
    sampleContent: row.sampleContent,
    updatedAt: iso(row.updatedAt),
  };
}

/** The fields the audit entry records: every column but the timestamp. */
function auditSnapshot(row: SiteSettingsRow): Record<string, unknown> {
  return auditFields(row, 'id', 'updatedAt');
}

/** `GET /site/settings`. The row is created when the seed never ran (a fresh test database). */
export async function getSiteSettings(deps: SiteDeps, actor: Actor): Promise<SiteSettingsDto> {
  requireSiteManage(actor);
  const row = await deps.db.transaction((tx) => lockSettings(tx, localYear(deps.now())));
  return toSettingsDto(row);
}

/**
 * `PATCH /site/settings` (M9-D4, D5, D13). Saving texts or photos clears `sample_content`
 * (comment of 2026-12-11); switches and the active year do not. Audited with field names and
 * values, in the same transaction.
 */
export async function updateSiteSettings(
  deps: SiteDeps,
  actor: Actor,
  input: SiteSettingsUpdate,
  meta: RequestMeta,
): Promise<SiteSettingsDto> {
  requireSiteManage(actor);
  const problem = siteSettingsProblem(input);
  if (problem !== null) throw siteProblemError(problem);

  const saved = await deps.db.transaction(async (tx) => {
    const current = await lockSettings(tx, localYear(deps.now()));
    await assertPublicImages(deps.files, tx, [input.heroImageFileId, input.aboutImageFileId]);

    const savesTextsOrPhotos =
      input.heroHeadline !== undefined ||
      input.heroSubline !== undefined ||
      input.heroImageFileId !== undefined ||
      input.aboutText !== undefined ||
      input.aboutImageFileId !== undefined ||
      input.aboutNumbers !== undefined ||
      input.instagramUrl !== undefined ||
      input.whatsapp !== undefined ||
      input.openingHours !== undefined ||
      input.directionsNote !== undefined ||
      input.mapUrl !== undefined;

    // Drizzle leaves a column alone when its value is `undefined`.
    const updated = await updateSettings(tx, {
      activeCircuitYear: input.activeCircuitYear,
      heroHeadline: patchText(input.heroHeadline),
      heroSubline: patchText(input.heroSubline),
      heroImageFileId: input.heroImageFileId,
      aboutText: patchText(input.aboutText),
      aboutImageFileId: input.aboutImageFileId,
      aboutNumbers: input.aboutNumbers,
      instagramUrl: patchText(input.instagramUrl),
      whatsapp: patchText(input.whatsapp),
      openingHours: patchText(input.openingHours),
      directionsNote: patchText(input.directionsNote),
      mapUrl: patchText(input.mapUrl),
      showRaces: input.showRaces,
      showAbout: input.showAbout,
      showPartners: input.showPartners,
      showNews: input.showNews,
      showEvents: input.showEvents,
      ...(savesTextsOrPhotos ? { sampleContent: false } : {}),
    });

    await recordAudit(tx, {
      actor,
      action: 'site.settings.update',
      entity: 'site_settings',
      entityId: null,
      before: auditSnapshot(current),
      after: auditSnapshot(updated),
      ip: meta.ip,
    });
    return toSettingsDto(updated);
  });
  deps.siteRevalidator.notify();
  return saved;
}

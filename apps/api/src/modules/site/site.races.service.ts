import {
  localYear,
  moveRaceDateByYears,
  siteRaceProblem,
  siteRaceStatus,
  type Actor,
  type CopyRaceYear,
  type SiteRaceCreate,
  type SiteRaceUpdate,
} from '@escolinha/shared';
import { HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import { withMadeCopies, type MadeCopies } from '../files/files.copies.js';
import {
  countRacesOfYear,
  deleteRace,
  findRace,
  insertRace,
  listRaceYears,
  listRacesOfYear,
  lockSettings,
  updateRace,
  type SiteRaceRow,
} from './site.repository.js';
import type { SiteRaceDto, SiteRacesListDto } from './site.schemas.js';
import {
  assertPublicImages,
  auditFields,
  iso,
  mediaUrl,
  patchText,
  requireSiteManage,
  siteProblemError,
  textOrNull,
  type RequestMeta,
  type SiteDeps,
} from './site.support.js';

const raceNotFound = () => notFound('not_found', 'Corrida não encontrada.');

export function toRaceDto(row: SiteRaceRow, now: Date): SiteRaceDto {
  return {
    id: row.id,
    circuitYear: row.circuitYear,
    title: row.title,
    raceDate: row.raceDate,
    city: row.city,
    place: row.place,
    imageFileId: row.imageFileId,
    imageUrl: mediaUrl(row.imageFileId),
    registrationUrl: row.registrationUrl,
    note: row.note,
    status: siteRaceStatus(row, now),
    isSample: row.isSample,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

/** What the audit entry records of a race: every column but the timestamps. */
function auditSnapshot(row: SiteRaceRow): Record<string, unknown> {
  return auditFields(row, 'id', 'createdAt', 'updatedAt');
}

/** `GET /site/races?year=`: the races of a year (default: the active year), oldest date first. */
export async function listSiteRaces(
  deps: SiteDeps,
  actor: Actor,
  year: number | undefined,
): Promise<SiteRacesListDto> {
  requireSiteManage(actor);
  const now = deps.now();
  const settings = await deps.db.transaction((tx) => lockSettings(tx, localYear(now)));
  const chosen = year ?? settings.activeCircuitYear;
  const [rows, years] = await Promise.all([
    listRacesOfYear(deps.db, chosen),
    listRaceYears(deps.db),
  ]);
  return {
    year: chosen,
    activeYear: settings.activeCircuitYear,
    years: [...new Set([...years, settings.activeCircuitYear])].sort((a, b) => a - b),
    items: rows.map((row) => toRaceDto(row, now)),
  };
}

/** `POST /site/races` (M9-D2). A race a client creates is never a sample. */
export async function createSiteRace(
  deps: SiteDeps,
  actor: Actor,
  input: SiteRaceCreate,
  meta: RequestMeta,
): Promise<SiteRaceDto> {
  requireSiteManage(actor);
  const problem = siteRaceProblem(input);
  if (problem !== null) throw siteProblemError(problem);

  const race = await deps.db.transaction(async (tx) => {
    await assertPublicImages(deps.files, tx, [input.imageFileId]);
    const created = await insertRace(tx, {
      circuitYear: input.circuitYear,
      title: input.title,
      raceDate: input.raceDate,
      city: input.city,
      place: textOrNull(input.place ?? null),
      imageFileId: input.imageFileId ?? null,
      registrationUrl: textOrNull(input.registrationUrl ?? null),
      note: textOrNull(input.note ?? null),
      isSample: false,
    });
    await recordAudit(tx, {
      actor,
      action: 'site.race.create',
      entity: 'site_race',
      entityId: created.id,
      after: auditSnapshot(created),
      ip: meta.ip,
    });
    return toRaceDto(created, deps.now());
  });
  deps.siteRevalidator.notify();
  return race;
}

/**
 * `PATCH /site/races/:id`. Editing a race clears `is_sample` (comment of 2026-12-11), so the
 * panel stops showing "Exemplo".
 */
export async function updateSiteRace(
  deps: SiteDeps,
  actor: Actor,
  id: string,
  input: SiteRaceUpdate,
  meta: RequestMeta,
): Promise<SiteRaceDto> {
  requireSiteManage(actor);
  const problem = siteRaceProblem(input);
  if (problem !== null) throw siteProblemError(problem);

  const race = await deps.db.transaction(async (tx) => {
    const current = await findRace(tx, id);
    if (!current) throw raceNotFound();
    await assertPublicImages(deps.files, tx, [input.imageFileId]);
    // Drizzle leaves a column alone when its value is `undefined`.
    const updated = await updateRace(tx, id, {
      circuitYear: input.circuitYear,
      title: input.title,
      raceDate: input.raceDate,
      city: input.city,
      place: patchText(input.place),
      imageFileId: input.imageFileId,
      registrationUrl: patchText(input.registrationUrl),
      note: patchText(input.note),
      isSample: false,
    });
    await recordAudit(tx, {
      actor,
      action: 'site.race.update',
      entity: 'site_race',
      entityId: id,
      before: auditSnapshot(current),
      after: auditSnapshot(updated),
      ip: meta.ip,
    });
    return toRaceDto(updated, deps.now());
  });
  deps.siteRevalidator.notify();
  return race;
}

/**
 * `DELETE /site/races/:id`. Removes the race and its banner from the public bucket (each race has a
 * banner of its own, so no other race loses its image). The object is deleted after the commit; a
 * banner some other row still uses is kept.
 */
export async function deleteSiteRace(
  deps: SiteDeps,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  requireSiteManage(actor);
  const removed = await deps.db.transaction(async (tx) => {
    const current = await findRace(tx, id);
    if (!current) throw raceNotFound();
    await deleteRace(tx, id);
    await recordAudit(tx, {
      actor,
      action: 'site.race.delete',
      entity: 'site_race',
      entityId: id,
      before: auditSnapshot(current),
      ip: meta.ip,
    });
    return current.imageFileId === null
      ? null
      : await deps.files.removePublicImage(tx, current.imageFileId);
  });
  deps.siteRevalidator.notify();
  if (removed === null) return;
  try {
    await deps.files.discardPublicUpload(removed);
  } catch {
    // The row is gone: the object is only wasted space. Fixed text, no key in the log.
    deps.log.warn({ job: 'site-race-delete' }, 'could not remove a deleted race banner object');
  }
}

/**
 * `POST /site/races/copy-year` (M9 §4.3): copies the races of `fromYear` into the empty `toYear`.
 * Dates move by one calendar year per year of difference, and each new race gets a public copy of
 * the banner of its own. The settings row is locked so two copies into one year cannot both pass
 * the empty check.
 */
export async function copySiteRaceYear(
  deps: SiteDeps,
  actor: Actor,
  input: CopyRaceYear,
  meta: RequestMeta,
): Promise<SiteRaceDto[]> {
  requireSiteManage(actor);
  const now = deps.now();
  const copyAll = (copies: MadeCopies) =>
    deps.db.transaction(async (tx) => {
      await lockSettings(tx, localYear(now));
      const sources = await listRacesOfYear(tx, input.fromYear);
      if (sources.length === 0) {
        throw new HttpError(404, 'year_empty', 'O ano escolhido não tem corridas para copiar.');
      }
      if ((await countRacesOfYear(tx, input.toYear)) > 0) {
        throw new HttpError(
          409,
          'year_not_empty',
          'O ano de destino já tem corridas. Apague-as antes de copiar.',
        );
      }
      // The banners are copied outside the transaction, which then runs again (DEV-359). Two races
      // may show the same banner, and each one gets its own copy.
      const bannerOf = ({ id, imageFileId }: SiteRaceRow) => `${id} ${imageFileId}`;
      copies.need(
        sources.flatMap((source) =>
          source.imageFileId === null
            ? []
            : [{ key: bannerOf(source), sourceFileId: source.imageFileId }],
        ),
      );
      const years = input.toYear - input.fromYear;
      const created: SiteRaceRow[] = [];
      for (const source of sources) {
        let imageFileId: string | null = null;
        if (source.imageFileId !== null) {
          const object = copies.take(bannerOf(source));
          if (object) {
            imageFileId = (await deps.files.insertPublicImage(tx, object, actor.userId)).id;
          }
        }
        created.push(
          await insertRace(tx, {
            circuitYear: input.toYear,
            title: source.title,
            raceDate: moveRaceDateByYears(source.raceDate, years),
            city: source.city,
            place: source.place,
            imageFileId,
            registrationUrl: source.registrationUrl,
            note: source.note,
            // A copy of a demo race is still demo content until someone edits it.
            isSample: source.isSample,
          }),
        );
      }
      await recordAudit(tx, {
        actor,
        action: 'site.race.copy',
        entity: 'site_race',
        entityId: null,
        after: {
          fromYear: input.fromYear,
          toYear: input.toYear,
          count: created.length,
          raceIds: created.map((race) => race.id),
        },
        ip: meta.ip,
      });
      return created
        .sort((a, b) => a.raceDate.localeCompare(b.raceDate) || a.title.localeCompare(b.title))
        .map((row) => toRaceDto(row, now));
    });
  const copied = await withMadeCopies(
    {
      // A banner that cannot be copied stops the whole copy, as before anything was created.
      make: (fileId) => deps.files.copyPublicImage(fileId, 'race'),
      async discard(objects) {
        await Promise.all(
          objects.map((object) => deps.files.discardPublicUpload(object).catch(() => undefined)),
        );
      },
    },
    copyAll,
  );
  deps.siteRevalidator.notify();
  return copied;
}

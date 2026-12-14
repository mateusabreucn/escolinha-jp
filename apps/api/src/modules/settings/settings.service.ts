import { Readable } from 'node:stream';
import { can, type Actor, type AttendanceSettingsBody } from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { forbidden, notFound, rateLimited } from '../../http/errors.js';
import type { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import type { FilesApi } from '../files/files.plugin.js';
import type { ReadFile } from '../files/files.multipart.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor } from '../auth/auth.repository.js';
import { NOOP_SITE_REVALIDATOR, type SiteRevalidator } from '../site/revalidate.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import {
  findAttendanceSettings,
  findCompetitionSettings,
  findFoundationSettings,
  lockAttendanceSettings,
  lockCompetitionSettings,
  lockFoundationSettings,
  updateAttendanceSettings,
  updateCompetitionSettings,
  updateFoundationSettings,
  type AttendanceSettingsRow,
  type CompetitionSettingsRow,
  type FoundationSettingsRow,
} from './settings.repository.js';
import type { CompetitionSettingsBody, FoundationSettingsBody } from './settings.schemas.js';

export type AttendanceSettings = AttendanceSettingsRow;

/** The column defaults (M6-D23), answered while the seed has not written the row. */
export const DEFAULT_ATTENDANCE_SETTINGS: AttendanceSettings = {
  lowAttendanceThreshold: 60,
  lowAttendanceMinDays: 3,
  noticeEmail: null,
};

/**
 * The attendance settings for other modules (the report, the monthly email), with no permission
 * check: the caller decides who sees what it builds from them.
 */
export async function attendanceSettingsFor(db: DbExecutor): Promise<AttendanceSettings> {
  return (await findAttendanceSettings(db)) ?? DEFAULT_ATTENDANCE_SETTINGS;
}

/** `GET /settings/attendance`: management and admin (M6-D23), 403 to anyone else. */
export async function readAttendanceSettings(db: Db, actor: Actor): Promise<AttendanceSettings> {
  if (!can(actor, 'settings.readAttendance')) throw forbidden();
  return attendanceSettingsFor(db);
}

/**
 * `PATCH /settings/attendance`: changes the fields sent (an empty notice email is stored as none),
 * audited as `settings.update` with the fields that changed. The audit `entity_id` is a uuid and
 * the foundation row's id is the integer 1, so the row is named by the entity alone (null id).
 */
export async function updateAttendanceSettingsAs(
  db: Db,
  actor: Actor,
  body: AttendanceSettingsBody,
  meta: RequestMeta,
  siteRevalidator: SiteRevalidator = NOOP_SITE_REVALIDATOR,
): Promise<AttendanceSettings> {
  if (!can(actor, 'settings.updateAttendance')) throw forbidden();
  let didChange = false;
  const result = await db.transaction(async (tx) => {
    const before = await lockAttendanceSettings(tx);
    const values: Partial<AttendanceSettings> = {};
    if (body.lowAttendanceThreshold !== undefined) {
      values.lowAttendanceThreshold = body.lowAttendanceThreshold;
    }
    if (body.lowAttendanceMinDays !== undefined) {
      values.lowAttendanceMinDays = body.lowAttendanceMinDays;
    }
    if (body.noticeEmail !== undefined) values.noticeEmail = body.noticeEmail;
    const after = await updateAttendanceSettings(tx, values);
    const changed = (Object.keys(values) as (keyof AttendanceSettings)[]).some(
      (field) => before[field] !== after[field],
    );
    if (changed) {
      didChange = true;
      await recordAudit(tx, {
        actor,
        action: 'settings.update',
        entity: 'foundation_settings',
        entityId: null,
        before: { ...before },
        after: { ...after },
        ip: meta.ip,
      });
    }
    return after;
  });
  if (didChange) siteRevalidator.notify();
  return result;
}

/** Configurações → Competições (M7-D31). */
export interface CompetitionSettings {
  cbatClubCode: string | null;
  cbatClubAcronym: string | null;
  /** The default travel authorization term; null until management uploads one. */
  travelTemplate: { name: string; uploadedAt: string } | null;
}

export interface CompetitionSettingsDeps {
  db: Db;
  files: Pick<FilesApi, 'storeUpload'>;
  /** Caps the templates read into memory at once, like the other uploads. */
  uploadSlots: SubmissionSlots;
}

export const templateMissing = () =>
  notFound('template_missing', 'Nenhum modelo de autorização foi enviado.');

/**
 * The default travel authorization template's file id, or null, for the events module (the
 * template of an event without its own, M7-D11). No permission check: the caller has checked the
 * actor reads the event.
 */
export async function defaultTravelTemplateFileId(db: DbExecutor): Promise<string | null> {
  return (await findCompetitionSettings(db))?.travelAuthorizationTemplateFileId ?? null;
}

async function competitionSettingsOf(db: DbExecutor): Promise<CompetitionSettings> {
  const row = await findCompetitionSettings(db);
  return {
    cbatClubCode: row?.cbatClubCode ?? null,
    cbatClubAcronym: row?.cbatClubAcronym ?? null,
    travelTemplate:
      row?.templateName && row.templateUploadedAt
        ? { name: row.templateName, uploadedAt: row.templateUploadedAt.toISOString() }
        : null,
  };
}

/** `GET /settings/competitions`: management and admin, 403 to anyone else. */
export async function readCompetitionSettings(db: Db, actor: Actor): Promise<CompetitionSettings> {
  if (!can(actor, 'settings.readCompetitions')) throw forbidden();
  return competitionSettingsOf(db);
}

const settingsAuditOf = (row: CompetitionSettingsRow) => ({ ...row });

/**
 * `PATCH /settings/competitions`: the club's CBAt code and acronym (an empty value is stored as
 * none), audited as `settings.update` with the fields that changed.
 */
export async function updateCompetitionSettingsAs(
  db: Db,
  actor: Actor,
  body: CompetitionSettingsBody,
  meta: RequestMeta,
  siteRevalidator: SiteRevalidator = NOOP_SITE_REVALIDATOR,
): Promise<CompetitionSettings> {
  if (!can(actor, 'settings.updateCompetitions')) throw forbidden();
  let changed = false;
  await db.transaction(async (tx) => {
    const before = await lockCompetitionSettings(tx);
    const values: Partial<CompetitionSettingsRow> = {};
    if (body.cbatClubCode !== undefined) values.cbatClubCode = body.cbatClubCode || null;
    if (body.cbatClubAcronym !== undefined) values.cbatClubAcronym = body.cbatClubAcronym || null;
    const after = await updateCompetitionSettings(tx, values);
    changed = await recordSettingsChange(tx, actor, before, after, meta);
  });
  if (changed) siteRevalidator.notify();
  return competitionSettingsOf(db);
}

async function recordSettingsChange(
  tx: DbExecutor,
  actor: Actor,
  before: CompetitionSettingsRow,
  after: CompetitionSettingsRow,
  meta: RequestMeta,
): Promise<boolean> {
  const changed = (Object.keys(after) as (keyof CompetitionSettingsRow)[]).some(
    (field) => before[field] !== after[field],
  );
  if (!changed) return false;
  await recordAudit(tx, {
    actor,
    action: 'settings.update',
    entity: 'foundation_settings',
    entityId: null,
    before: settingsAuditOf(before),
    after: settingsAuditOf(after),
    ip: meta.ip,
  });
  return true;
}

/**
 * `PUT /settings/competitions/travel-template`: stores a new default template (PDF, 10 MB) and
 * points the settings at it; the previous file stays stored, unreferenced. Audited as
 * `settings.update`. The permission check runs before the body is read; a 429 answers when every
 * upload slot is taken.
 */
export async function putTravelTemplate(
  deps: CompetitionSettingsDeps,
  actor: Actor,
  readFile: () => Promise<ReadFile>,
  meta: RequestMeta,
): Promise<CompetitionSettings> {
  if (!can(actor, 'settings.updateCompetitions')) throw forbidden();
  if (!deps.uploadSlots.tryAcquire()) throw rateLimited();
  try {
    const file = await readFile();
    await deps.db.transaction(async (tx) => {
      const before = await lockCompetitionSettings(tx);
      const stored = await deps.files.storeUpload(
        tx,
        { file: Readable.from(file.bytes), filename: file.filename },
        { kind: 'event_authorization_template', uploadedBy: actor.userId },
      );
      const after = await updateCompetitionSettings(tx, {
        travelAuthorizationTemplateFileId: stored.id,
      });
      await recordSettingsChange(tx, actor, before, after, meta);
    });
  } finally {
    deps.uploadSlots.release();
  }
  return competitionSettingsOf(deps.db);
}

/** `GET /settings/competitions/travel-template`: the file id to stream; 404 `template_missing`. */
export async function travelTemplateFileId(db: Db, actor: Actor): Promise<string> {
  if (!can(actor, 'settings.readCompetitions')) throw forbidden();
  const fileId = await defaultTravelTemplateFileId(db);
  if (fileId === null) throw templateMissing();
  return fileId;
}

export type FoundationSettings = FoundationSettingsRow;

const EMPTY_FOUNDATION_SETTINGS: FoundationSettings = {
  name: null,
  address: null,
  phone: null,
  email: null,
};

/** `GET /settings/foundation`: management and admin (M9-D4/D11), 403 to anyone else. */
export async function readFoundationSettings(db: Db, actor: Actor): Promise<FoundationSettings> {
  if (!can(actor, 'settings.readFoundation')) throw forbidden();
  return (await findFoundationSettings(db)) ?? EMPTY_FOUNDATION_SETTINGS;
}

/**
 * `PATCH /settings/foundation`: changes the foundation's public name, address, phone and e-mail
 * (never CNPJ), audited as `settings.update` on `foundation_settings` and followed by one site
 * revalidation after commit. An empty or no-op patch changes nothing and sends no revalidation.
 */
export async function updateFoundationSettingsAs(
  db: Db,
  actor: Actor,
  body: FoundationSettingsBody,
  meta: RequestMeta,
  siteRevalidator: SiteRevalidator = NOOP_SITE_REVALIDATOR,
): Promise<FoundationSettings> {
  if (!can(actor, 'settings.updateFoundation')) throw forbidden();
  const values: Partial<FoundationSettings> = {};
  if (body.name !== undefined) values.name = body.name;
  if (body.address !== undefined) values.address = body.address;
  if (body.phone !== undefined) values.phone = body.phone;
  if (body.email !== undefined) values.email = body.email;
  if (Object.keys(values).length === 0) {
    return (await findFoundationSettings(db)) ?? EMPTY_FOUNDATION_SETTINGS;
  }

  let didChange = false;
  const result = await db.transaction(async (tx) => {
    const before = await lockFoundationSettings(tx);
    const after = await updateFoundationSettings(tx, values);
    const changed = (Object.keys(values) as (keyof FoundationSettings)[]).some(
      (field) => before[field] !== after[field],
    );
    if (changed) {
      didChange = true;
      await recordAudit(tx, {
        actor,
        action: 'settings.update',
        entity: 'foundation_settings',
        entityId: null,
        before: { ...before },
        after: { ...after },
        ip: meta.ip,
      });
    }
    return after;
  });
  if (didChange) siteRevalidator.notify();
  return result;
}

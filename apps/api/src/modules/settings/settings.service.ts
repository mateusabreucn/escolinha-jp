import { can, type Actor, type AttendanceSettingsBody } from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { forbidden } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor } from '../auth/auth.repository.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import {
  findAttendanceSettings,
  lockAttendanceSettings,
  updateAttendanceSettings,
  type AttendanceSettingsRow,
} from './settings.repository.js';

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
): Promise<AttendanceSettings> {
  if (!can(actor, 'settings.updateAttendance')) throw forbidden();
  return db.transaction(async (tx) => {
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
}

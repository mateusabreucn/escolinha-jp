import { attendanceSettingsBodySchema } from '@escolinha/shared';
import { z } from 'zod';

/** `PATCH /settings/attendance`: the shared schema, so the panel's form validates the same. */
export const updateAttendanceSettingsBodySchema = attendanceSettingsBodySchema;

/** Configurações → "Frequência e avisos" (M6-D23). */
export const attendanceSettingsSchema = z
  .object({
    /** Below this whole percentage an athlete is flagged (1–100). */
    lowAttendanceThreshold: z.number().int(),
    /** The flag applies only with at least this many expected days (1–31). */
    lowAttendanceMinDays: z.number().int(),
    /** "E-mail de avisos da gestão"; null: the monthly report is not sent (M6-D21). */
    noticeEmail: z.string().nullable(),
  })
  .meta({ id: 'AttendanceSettings' });

import { isStaff } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * Foundation settings (`foundation_settings`). "Frequência e avisos" (M6-D23): threshold, minimum
 * expected days and the notice email; management and admin read and edit.
 * "Competições" (M7-D31): CBAt club code, acronym and the default travel authorization template;
 * management and admin read and edit.
 */
export const settingsPolicy = definePolicy('settings', {
  readAttendance: isStaff,
  updateAttendance: isStaff,
  readCompetitions: isStaff,
  updateCompetitions: isStaff,
});

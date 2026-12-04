// Every module's policy, one line each (M3-D14). To add a module, create
// `policies/<module>.ts` with `definePolicy` and add its export line here. Nothing else changes:
// `can()` and its action types read this file.
export { assignmentsPolicy } from './policies/assignments.js';
export { athleteHealthPolicy } from './policies/athlete-health.js';
export { athleteSocioeconomicPolicy } from './policies/athlete-socioeconomic.js';
export { athleteWeekPolicy } from './policies/athlete-week.js';
export { athletesPolicy } from './policies/athletes.js';
export { attendanceJustificationsPolicy } from './policies/attendance-justifications.js';
export { attendanceMonthsPolicy } from './policies/attendance-months.js';
export { attendancePolicy } from './policies/attendance.js';
export { auditLogsPolicy } from './policies/audit-logs.js';
export { catalogsPolicy } from './policies/catalogs.js';
export { coachesPolicy } from './policies/coaches.js';
export { documentsPolicy } from './policies/documents.js';
export { enrollmentsPolicy } from './policies/enrollments.js';
export { feedbackCommentsPolicy } from './policies/feedback-comments.js';
export { feedbackPolicy } from './policies/feedback.js';
export { groupsPolicy } from './policies/groups.js';
export { guardiansPolicy } from './policies/guardians.js';
export { rolesPolicy } from './policies/roles.js';
export { sessionsPolicy } from './policies/sessions.js';
export { settingsPolicy } from './policies/settings.js';
export { trainingsPolicy } from './policies/trainings.js';
export { usersPolicy } from './policies/users.js';

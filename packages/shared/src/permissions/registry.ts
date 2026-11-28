// Every module's policy, one line each (M3-D14). To add a module, create
// `policies/<module>.ts` with `definePolicy` and add its export line here. Nothing else changes:
// `can()` and its action types read this file.
export { athleteHealthPolicy } from './policies/athlete-health.js';
export { athleteSocioeconomicPolicy } from './policies/athlete-socioeconomic.js';
export { athletesPolicy } from './policies/athletes.js';
export { auditLogsPolicy } from './policies/audit-logs.js';
export { catalogsPolicy } from './policies/catalogs.js';
export { documentsPolicy } from './policies/documents.js';
export { enrollmentsPolicy } from './policies/enrollments.js';
export { guardiansPolicy } from './policies/guardians.js';
export { rolesPolicy } from './policies/roles.js';
export { sessionsPolicy } from './policies/sessions.js';
export { usersPolicy } from './policies/users.js';

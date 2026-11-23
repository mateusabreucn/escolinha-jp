// Every module's policy, one line each (M3-D14). To add a module, create
// `policies/<module>.ts` with `definePolicy` and add its export line here. Nothing else changes:
// `can()` and its action types read this file.
export { auditLogsPolicy } from './policies/audit-logs.js';
export { rolesPolicy } from './policies/roles.js';
export { sessionsPolicy } from './policies/sessions.js';
export { usersPolicy } from './policies/users.js';

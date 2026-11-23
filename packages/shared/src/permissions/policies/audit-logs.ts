import { definePolicy } from '../define-policy.js';
import { hasRole, type Actor } from '../types.js';

const isAdmin = (actor: Actor) => hasRole(actor, 'admin');

/** The "Relatório de auditoria" and its CSV export: admin only (system spec §3.4). */
export const auditLogsPolicy = definePolicy('audit-logs', {
  read: isAdmin,
  export: isAdmin,
});

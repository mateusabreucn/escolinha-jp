import { definePolicy, type Rule } from '../define-policy.js';
import { isStaff } from '../athlete-access.js';
import { readsEvent, type EventRef } from '../event-access.js';

const readEvent: Rule<EventRef> = (actor, event) => readsEvent(actor, event);

/**
 * Events (M7 spec §4.1, M7-D3, D4).
 *
 * - `list`: every signed-in user; the service keeps the rows `read` allows.
 * - `read`, `readTemplate`: staff and every coach on every event; everyone on an open event; the
 *   athlete and linked guardians on an exclusive one only through a participation of theirs.
 *   Anyone else gets 404.
 * - `manage`: create, edit, cancel, delete and upload the template. Management and admin. The
 *   service checks `read` first, so a coach gets 403 and an outsider 404.
 */
export const eventsPolicy = definePolicy('events', {
  list: () => true,
  read: readEvent,
  readTemplate: readEvent,
  manage: isStaff,
});

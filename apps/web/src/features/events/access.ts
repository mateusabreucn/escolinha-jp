import { can, type Actor } from '@escolinha/shared';

/**
 * Who has the "Eventos" screens: management, admin and any coach (spec M7 §4.2). Families meet
 * events in "Minha área". The API still checks every request; what may be done to one event comes
 * from the flags of its view.
 */
export const canSeeEvents = (actor: Actor | null): boolean =>
  can(actor, 'events.manage') || (actor?.roles.includes('coach') ?? false);

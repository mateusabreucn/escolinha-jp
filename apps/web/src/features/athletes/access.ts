import { can, type Actor } from '@escolinha/shared';

/**
 * Who has the "Atletas" screen: whoever `GET /athletes` answers. The route lists every athlete for
 * `athletes.list` and the coached ones for `athletes.pick` (M5-D1, M5-D2); which of the two came
 * back is the response's `view`, and the screens branch on that.
 */
export const canListAthletes = (actor: Actor | null): boolean =>
  can(actor, 'athletes.list') || can(actor, 'athletes.pick');

/**
 * The same choice `GET /athletes` makes: without `athletes.list` it answers the coach view. Known
 * from the session, so the screen is right before the list arrives, and when it fails.
 */
export const listsAsCoach = (actor: Actor | null): boolean => !can(actor, 'athletes.list');

import { can, isMinorOn, type Actor } from '@escolinha/shared';
import { todayInBrazil } from '@/lib/format-day';

/** What the signed-in person may send in `PATCH /athletes/:id` (M4-D16, M4-D23). */
export interface EditableFields {
  /** Personal data, address, school, sizes and the emergency contact. */
  personalData: boolean;
  /** `cpf` and `birthDate`, once registered: management and admin only. */
  lockedIdentity: boolean;
  /** `contactEmail`: management, admin and the athlete themself; never a guardian. */
  contactEmail: boolean;
  /** `imageConsent: true`: not a minor about themself. Withdrawing (false) needs only `update`. */
  grantImageConsent: boolean;
}

/**
 * The permissions behind the personal data form. A field the person may not change is left out of
 * the request body, never sent with its stored value: the API answers 403 `locked_field` for a
 * locked field that is merely present. `can()` hides UI only; the API stays the authority.
 */
export function editableFields(
  actor: Actor,
  athlete: { id: string; birthDate: string | null },
  today: string = todayInBrazil(),
): EditableFields {
  const ref = { athleteId: athlete.id };
  // Without a birth date nobody can tell the athlete is an adult, so they count as a minor.
  const minor = athlete.birthDate === null ? true : isMinorOn(athlete.birthDate, today);
  return {
    personalData: can(actor, 'athletes.update', ref),
    lockedIdentity: can(actor, 'athletes.updateLocked', ref),
    contactEmail: can(actor, 'athletes.updateContactEmail', ref),
    grantImageConsent: can(actor, 'athletes.grantImageConsent', { ...ref, minor }),
  };
}

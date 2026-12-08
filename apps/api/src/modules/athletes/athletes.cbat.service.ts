import { can, parseSusCardNumber, type Actor } from '@escolinha/shared';
import type { z } from 'zod';
import { HttpError } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import { isUniqueViolation } from '../users/users.service.js';
import { updateAthlete, type AthleteRow } from './athletes.repository.js';
import type {
  athleteCbatResponseSchema,
  athleteCbatSchema,
  UpdateAthleteCbatBody,
} from './athletes.schemas.js';
import {
  authorized,
  authorizedForUpdate,
  type AthletesDeps,
  type RequestMeta,
} from './athletes.service.js';

/** The athlete's CBAt data (M7-D30). The SUS card number never goes into a message or a log. */

const CBAT_FIELDS = ['cbatNumber', 'cbatInscriptionValidUntil', 'susCardNumber'] as const;

const invalidSusCard = () =>
  new HttpError(400, 'invalid_sus_card', 'O número do Cartão SUS deve ter 15 dígitos.');
const cbatNumberTaken = () =>
  new HttpError(
    409,
    'cbat_number_taken',
    'Este número de registro CBAt já está cadastrado para outro atleta.',
  );

type AthleteCbat = z.input<typeof athleteCbatSchema>;

function fullCbat(athlete: Pick<AthleteRow, (typeof CBAT_FIELDS)[number]>): AthleteCbat {
  return {
    view: 'full',
    cbatNumber: athlete.cbatNumber,
    cbatInscriptionValidUntil: athlete.cbatInscriptionValidUntil,
    susCardNumber: athlete.susCardNumber,
  };
}

/**
 * `GET /athletes/:id/cbat`. Without `readSusCardNumber` (a coach of the athlete) the body is built
 * without the SUS number. 404 to anyone who may not read it.
 */
export async function getAthleteCbat(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
): Promise<z.input<typeof athleteCbatResponseSchema>> {
  const { athlete } = await authorized(deps.db, actor, id, 'athleteCbat.read', 'athleteCbat.read');
  if (can(actor, 'athleteCbat.readSusCardNumber', { athleteId: athlete.id })) {
    return fullCbat(athlete);
  }
  return {
    view: 'coach',
    cbatNumber: athlete.cbatNumber,
    cbatInscriptionValidUntil: athlete.cbatInscriptionValidUntil,
  };
}

/**
 * `PATCH /athletes/:id/cbat`: management, admin, the athlete and linked guardians; a coach of the
 * athlete gets 403. Audited `athlete.cbat_update` when a value really changed, the SUS number by
 * name only.
 */
export async function updateAthleteCbat(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  body: UpdateAthleteCbatBody,
  meta: RequestMeta,
): Promise<AthleteCbat> {
  try {
    return await deps.db.transaction(async (tx) => {
      const { athlete } = await authorizedForUpdate(
        tx,
        actor,
        id,
        'athleteCbat.update',
        'athleteCbat.read',
      );
      const values = { ...body };
      if (typeof values.susCardNumber === 'string') {
        const digits = parseSusCardNumber(values.susCardNumber);
        if (digits === null) throw invalidSusCard();
        values.susCardNumber = digits;
      }

      const changed = CBAT_FIELDS.filter(
        (field) => values[field] !== undefined && values[field] !== athlete[field],
      );
      // Nothing to write: Drizzle refuses an empty `set`, and there is nothing to audit.
      if (changed.length === 0) return fullCbat(athlete);

      const after = Object.fromEntries(changed.map((field) => [field, values[field]]));
      await updateAthlete(tx, athlete.id, after);
      await recordAudit(tx, {
        actor,
        action: 'athlete.cbat_update',
        entity: 'athlete',
        entityId: athlete.id,
        before: Object.fromEntries(changed.map((field) => [field, athlete[field]])),
        after,
        ip: meta.ip,
        sensitiveFields: ['susCardNumber'],
      });
      return fullCbat({ ...athlete, ...after });
    });
  } catch (error) {
    // `athletes.cbat_number` is the only unique column this route writes.
    if (isUniqueViolation(error)) throw cbatNumberTaken();
    throw error;
  }
}

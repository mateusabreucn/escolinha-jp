import { can, type Actor } from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { forbidden, notFound, rateLimited, unauthorized } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { ReloadActor } from '../auth/auth.plugin.js';
import type { DbTransaction } from '../auth/auth.repository.js';
import type { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import type { FilesApi } from '../files/files.plugin.js';
import type { StoredFile } from '../files/files.service.js';
import { findPersonPhoto, lockPersonPhoto, setPersonPhoto } from './own-photo.repository.js';

/** A photo read from the request into memory, within the photo limit; its type not yet checked. */
export interface PhotoUpload {
  filename: string;
  bytes: Buffer;
}

export interface PhotoDeps {
  db: Db;
  /** Checked uploads (M4-D5): the photo is stored through it, after the caller's `can()`. */
  files: Pick<FilesApi, 'prepareUpload' | 'storePrepared' | 'discardUpload'>;
  /** Photos being read and stored right now, across every user (MAX_CONCURRENT_PHOTO_UPLOADS). */
  photoSlots: SubmissionSlots;
}

/** What the routes pass about the request: the client IP for the audit entry. */
interface RequestMeta {
  ip: string | null;
}

const ENTITY = 'person';

const photoNotFound = () => notFound('photo_not_found', 'Você ainda não tem foto.');

/**
 * Gives a person a new photo: one slot, the body, the image processed outside any transaction
 * (DEV-359), then one transaction. The one path of a photo into `people.photo_file_id`, for the
 * athlete profile and for "Minha conta". The caller checks the permission **before** calling (a
 * 429 never stands in for a refusal, and neither a byte is read nor an image processed for someone
 * who may not send); `change` checks it again on the locked row, for the caller as they are after
 * the wait, calls `link` with that person's id, and writes its audit entry. The previous file is
 * kept: nothing is deleted.
 */
export async function replacePhoto(
  deps: PhotoDeps,
  reloadActor: ReloadActor,
  readPhoto: () => Promise<PhotoUpload>,
  change: (
    tx: DbTransaction,
    actor: Actor,
    link: (personId: string) => Promise<string>,
  ) => Promise<void>,
): Promise<void> {
  // Freed whatever happens next: success, refusal, a database error or a client that goes away
  // mid-upload.
  if (!deps.photoSlots.tryAcquire()) throw rateLimited();
  let stored: StoredFile | undefined;
  try {
    const upload = await deps.files.prepareUpload(await readPhoto(), 'athlete_photo');
    await deps.db.transaction(async (tx) => {
      const actor = await reloadActor(tx);
      await change(tx, actor, async (personId) => {
        stored = await deps.files.storePrepared(tx, upload, actor.userId);
        await setPersonPhoto(tx, personId, stored.id);
        return stored.id;
      });
    });
  } catch (error) {
    if (stored !== undefined) await deps.files.discardUpload(stored).catch(() => undefined);
    throw error;
  } finally {
    deps.photoSlots.release();
  }
}

/** The person every function below acts on: always the actor's own, never an id of the request. */
function ownPersonId(
  actor: Actor,
  action: 'ownPhoto.read' | 'ownPhoto.update' | 'ownPhoto.remove',
) {
  if (!can(actor, action, { personId: actor.personId })) throw forbidden();
  return actor.personId;
}

/** `GET /me/photo`: the file id of the caller's photo, or 404 `photo_not_found`. */
export async function ownPhotoFileId(deps: Pick<PhotoDeps, 'db'>, actor: Actor): Promise<string> {
  const person = await findPersonPhoto(deps.db, ownPersonId(actor, 'ownPhoto.read'));
  if (!person?.photoFileId) throw photoNotFound();
  return person.photoFileId;
}

/** `PUT /me/photo`: sends or replaces the caller's photo. Audited as `person.photo_update`. */
export async function putOwnPhoto(
  deps: PhotoDeps,
  actor: Actor,
  readPhoto: () => Promise<PhotoUpload>,
  reloadActor: ReloadActor,
  meta: RequestMeta,
): Promise<void> {
  ownPersonId(actor, 'ownPhoto.update');
  await replacePhoto(deps, reloadActor, readPhoto, async (tx, current, link) => {
    const personId = ownPersonId(current, 'ownPhoto.update');
    const person = await lockPersonPhoto(tx, personId);
    if (!person) throw unauthorized();
    const photoFileId = await link(personId);
    await recordAudit(tx, {
      actor: current,
      action: 'person.photo_update',
      entity: ENTITY,
      entityId: personId,
      before: { photoFileId: person.photoFileId },
      after: { photoFileId },
      ip: meta.ip,
    });
  });
}

/**
 * `DELETE /me/photo`: the person has no photo from now on. The file itself is kept, as on a replace
 * (M4-D5), but nothing links to it, so no route serves it. Audited as `person.photo_remove` only
 * when there was one.
 */
export async function removeOwnPhoto(
  deps: Pick<PhotoDeps, 'db'>,
  actor: Actor,
  meta: RequestMeta,
): Promise<void> {
  const personId = ownPersonId(actor, 'ownPhoto.remove');
  await deps.db.transaction(async (tx) => {
    const person = await lockPersonPhoto(tx, personId);
    if (!person?.photoFileId) return;
    await setPersonPhoto(tx, personId, null);
    await recordAudit(tx, {
      actor,
      action: 'person.photo_remove',
      entity: ENTITY,
      entityId: personId,
      before: { photoFileId: person.photoFileId },
      after: { photoFileId: null },
      ip: meta.ip,
    });
  });
}

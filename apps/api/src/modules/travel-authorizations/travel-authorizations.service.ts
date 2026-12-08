import { Readable } from 'node:stream';
import {
  can,
  eventLastDayEnded,
  evaluateTravelAuthorization,
  travelAuthorizationRequired,
  type Actor,
  type TravelAuthorizationReviewBody,
} from '@escolinha/shared';
import { DrizzleQueryError } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound, rateLimited } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import type { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import { athleteSummaries } from '../events/events.repository.js';
import { eventCancelled } from '../events/events.service.js';
import {
  loadParticipation,
  participationNotFound,
  type LoadedParticipation,
} from '../events/participations.service.js';
import type { ReadFile } from '../files/files.multipart.js';
import type { FilesApi } from '../files/files.plugin.js';
import type { StoredFile } from '../files/files.service.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import {
  findAuthorization,
  insertAuthorization,
  latestAuthorization,
  lockAuthorization,
  pendingQueue,
  updateReview,
  versionById,
  versionsOf,
  type TravelAuthorizationRow,
  type VersionRow,
} from './travel-authorizations.repository.js';
import type {
  TravelAuthorizationQueue,
  TravelAuthorizationSummary,
  TravelAuthorizationVersion,
} from './travel-authorizations.schemas.js';

// Travel authorizations (M7-D11). A write locks the event `FOR SHARE`, then the participation
// `FOR SHARE` (`ParticipationLock` in the events repository), then, for a review, the version
// `FOR UPDATE`. So an upload or a review never runs beside an edit, a cancel, a removal or an RSVP
// change, and two reviews of one version run in turn. Two uploads at once both pass the share
// locks; the unique (participation, version) index keeps one and the other answers 409.

export interface TravelAuthorizationsDeps {
  db: Db;
  now: () => Date;
  files: Pick<FilesApi, 'storeUpload' | 'discardUpload'>;
  /** Caps the files read into memory at once, like the other uploads. */
  uploadSlots: SubmissionSlots;
  log: Pick<FastifyBaseLogger, 'error'>;
}

const ENTITY = 'travel_authorization';
const VERSION_UNIQUE = 'travel_authorizations_participation_version_unique';

const authorizationNotFound = () =>
  notFound('travel_authorization_not_found', 'Autorização de viagem não encontrada.');
const guardianOnly = () =>
  new HttpError(
    403,
    'travel_authorization_guardian_only',
    'Só um responsável pelo atleta ou a gestão pode enviar a autorização de viagem.',
  );
const notRequired = () =>
  new HttpError(
    409,
    'travel_authorization_not_required',
    'Este atleta não precisa de autorização de viagem para este evento.',
  );
const underReview = () =>
  new HttpError(
    409,
    'travel_authorization_under_review',
    'A autorização enviada ainda está em análise.',
  );
const alreadyApproved = () =>
  new HttpError(
    409,
    'travel_authorization_approved',
    'A autorização deste evento já foi aprovada.',
  );
const closed = () =>
  new HttpError(
    409,
    'travel_authorization_closed',
    'O evento já terminou. Fale com a gestão para enviar a autorização.',
  );
const notLatest = () =>
  new HttpError(
    409,
    'travel_authorization_not_latest',
    'Só a versão mais recente da autorização pode ser analisada.',
  );
const decided = () =>
  new HttpError(409, 'travel_authorization_decided', 'Esta autorização já foi analisada.');

function toVersion(row: VersionRow): TravelAuthorizationVersion {
  return {
    id: row.id,
    participationId: row.participationId,
    version: row.version,
    status: row.status,
    originalName: row.originalName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    uploadedAt: row.uploadedAt.toISOString(),
    uploadedBy: { name: row.uploaderName },
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    reviewedBy: row.reviewerName === null ? null : { name: row.reviewerName },
    reviewNote: row.reviewNote,
  };
}

async function versionView(db: DbExecutor, id: string): Promise<TravelAuthorizationVersion> {
  const row = await versionById(db, id);
  if (!row) throw new Error('the travel authorization version is gone');
  return toVersion(row);
}

/** The athlete's birth date (null counts as a minor, M4-D23). */
async function birthDateOf(db: DbExecutor, athleteId: string): Promise<string | null> {
  const [athlete] = await athleteSummaries(db, [athleteId]);
  if (!athlete) throw participationNotFound();
  return athlete.birthDate;
}

/**
 * Why a new version may not be sent now, or `null` (M7-D11, D8). Management and admin (who
 * review) may still send one after the event's last day; a guardian may not.
 */
function uploadProblem(
  actor: Actor,
  { event, participation, ref }: LoadedParticipation,
  birthDate: string | null,
  latest: Pick<TravelAuthorizationRow, 'status'> | undefined,
  now: Date,
): HttpError | null {
  if (event.row.cancelledAt !== null) return eventCancelled();
  if (!travelAuthorizationRequired(event.row, birthDate, participation.rsvp)) return notRequired();
  if (!can(actor, 'travelAuthorizations.review', ref) && eventLastDayEnded(event.row, now)) {
    return closed();
  }
  if (latest?.status === 'pending') return underReview();
  if (latest?.status === 'approved') return alreadyApproved();
  return null;
}

/** Throws the refusal of an upload on the loaded participation, as it is in `db`. */
async function checkUpload(
  db: DbExecutor,
  actor: Actor,
  loaded: LoadedParticipation,
  now: Date,
): Promise<void> {
  if (!can(actor, 'travelAuthorizations.upload', loaded.ref)) throw guardianOnly();
  const problem = uploadProblem(
    actor,
    loaded,
    await birthDateOf(db, loaded.participation.athleteId),
    await latestAuthorization(db, loaded.participation.id),
    now,
  );
  if (problem) throw problem;
}

function isVersionTaken(error: unknown): boolean {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  const pg = cause as { code?: unknown; constraint_name?: unknown } | undefined;
  return pg?.code === '23505' && pg.constraint_name === VERSION_UNIQUE;
}

/**
 * `POST /participations/:id/travel-authorizations` (M7-D11): a linked guardian or management
 * sends the signed term (PDF, JPEG or PNG, 10 MB) as a new pending version. 403
 * `travel_authorization_guardian_only` for the athlete and any coach; 404 for who does not see
 * the participation. 409 `event_cancelled`, `travel_authorization_not_required`,
 * `_closed` (a guardian after the last day), `_under_review`, `_approved`. Every check runs before
 * the body is read and again under the locks; 429 when every upload slot is taken. When the
 * transaction fails after the file was stored, the stored object is removed. Audited
 * `travel_authorization.upload`.
 */
export async function uploadAuthorization(
  deps: TravelAuthorizationsDeps,
  actor: Actor,
  participationId: string,
  readFile: () => Promise<ReadFile>,
  meta: RequestMeta,
): Promise<TravelAuthorizationVersion> {
  await checkUpload(
    deps.db,
    actor,
    await loadParticipation(deps.db, actor, participationId),
    deps.now(),
  );
  if (!deps.uploadSlots.tryAcquire()) throw rateLimited();
  try {
    // Read before the transaction: a slow upload never holds a connection or a row lock.
    const file = await readFile();
    return await storeAuthorization(deps, actor, participationId, file, meta);
  } finally {
    deps.uploadSlots.release();
  }
}

async function storeAuthorization(
  deps: TravelAuthorizationsDeps,
  actor: Actor,
  participationId: string,
  file: ReadFile,
  meta: RequestMeta,
): Promise<TravelAuthorizationVersion> {
  let stored: StoredFile | undefined;
  let rolledBack = false;
  try {
    return await deps.db.transaction(async (tx) => {
      try {
        const loaded = await loadParticipation(tx, actor, participationId, tx, 'share');
        await checkUpload(tx, actor, loaded, deps.now());
        stored = await deps.files.storeUpload(
          tx,
          { file: Readable.from(file.bytes), filename: file.filename },
          { kind: 'travel_authorization', uploadedBy: actor.userId },
        );
        const version = ((await latestAuthorization(tx, participationId))?.version ?? 0) + 1;
        const row = await insertAuthorization(tx, {
          participationId,
          version,
          fileId: stored.id,
          uploadedBy: actor.userId,
        });
        await recordAudit(tx, {
          actor,
          action: 'travel_authorization.upload',
          entity: ENTITY,
          entityId: row.id,
          after: {
            participationId,
            eventId: loaded.participation.eventId,
            athleteId: loaded.participation.athleteId,
            version,
            fileId: stored.id,
          },
          ip: meta.ip,
        });
        return versionView(tx, row.id);
      } catch (error) {
        // Thrown inside the callback: the transaction is rolled back, never committed.
        rolledBack = true;
        throw error;
      }
    });
  } catch (error) {
    if (rolledBack && stored) {
      try {
        await deps.files.discardUpload(stored);
      } catch (discardError) {
        // The row went with the rollback, so the object is never served; it is only left over.
        deps.log.error(
          { err: discardError, fileId: stored.id },
          'could not remove the stored travel authorization of a failed upload',
        );
      }
    }
    // Another upload took this version at the same moment: it is the one under review now.
    if (isVersionTaken(error)) throw underReview();
    throw error;
  }
}

/**
 * `GET /participations/:id/travel-authorizations`: the athlete, linked guardians, management and
 * admin get the state and every version, newest first. 403 for a coach, who sees the participant
 * list; 404 for who does not see the participation.
 */
export async function authorizationSummary(
  deps: TravelAuthorizationsDeps,
  actor: Actor,
  participationId: string,
): Promise<TravelAuthorizationSummary> {
  const loaded = await loadParticipation(deps.db, actor, participationId);
  if (!can(actor, 'travelAuthorizations.read', loaded.ref)) throw forbidden();
  const now = deps.now();
  const birthDate = await birthDateOf(deps.db, loaded.participation.athleteId);
  const versions = await versionsOf(deps.db, participationId);
  const latest = versions[0];
  const state = evaluateTravelAuthorization(
    loaded.event.row,
    birthDate,
    loaded.participation.rsvp,
    latest?.status ?? null,
    now,
  );
  return {
    participationId,
    ...state,
    canUpload:
      can(actor, 'travelAuthorizations.upload', loaded.ref) &&
      uploadProblem(actor, loaded, birthDate, latest, now) === null,
    versions: versions.map(toVersion),
  };
}

/**
 * The version and its participation as the caller may see them, 404
 * `travel_authorization_not_found` otherwise (the participation's 404 becomes the version's).
 */
async function loadAuthorization(
  db: DbExecutor,
  actor: Actor,
  id: string,
  tx?: DbTransaction,
): Promise<{ row: TravelAuthorizationRow; loaded: LoadedParticipation }> {
  const row = await findAuthorization(db, id);
  if (!row) throw authorizationNotFound();
  try {
    const loaded = await loadParticipation(db, actor, row.participationId, tx, 'share');
    return { row, loaded };
  } catch (error) {
    if (error instanceof HttpError && error.statusCode === 404) throw authorizationNotFound();
    throw error;
  }
}

/** `GET /travel-authorizations/:id/file`: the file id to stream, after `read` (403 for a coach). */
export async function authorizationFileId(
  deps: TravelAuthorizationsDeps,
  actor: Actor,
  id: string,
): Promise<string> {
  const { row, loaded } = await loadAuthorization(deps.db, actor, id);
  if (!can(actor, 'travelAuthorizations.read', loaded.ref)) throw forbidden();
  return row.fileId;
}

/**
 * `POST /travel-authorizations/:id/review` (M7-D11): management and admin approve the latest
 * pending version, or ask for a new upload with a note on the latest pending or approved one
 * (nothing is deleted). 403 for the family and coaches, 404 for who does not see it. 409
 * `event_cancelled`, `travel_authorization_not_latest`, `_decided`. Audited
 * `travel_authorization.approve` / `.request_resubmission` (the note only as changed).
 */
export async function reviewAuthorization(
  deps: TravelAuthorizationsDeps,
  actor: Actor,
  id: string,
  body: TravelAuthorizationReviewBody,
  meta: RequestMeta,
): Promise<TravelAuthorizationVersion> {
  const unlocked = await loadAuthorization(deps.db, actor, id);
  if (!can(actor, 'travelAuthorizations.review', unlocked.loaded.ref)) throw forbidden();
  return deps.db.transaction(async (tx) => {
    const { loaded } = await loadAuthorization(tx, actor, id, tx);
    if (!can(actor, 'travelAuthorizations.review', loaded.ref)) throw forbidden();
    const row = await lockAuthorization(tx, id);
    if (!row) throw authorizationNotFound();
    if (loaded.event.row.cancelledAt !== null) throw eventCancelled();
    if ((await latestAuthorization(tx, row.participationId))?.id !== row.id) throw notLatest();
    const allowed =
      body.decision === 'approved'
        ? row.status === 'pending'
        : row.status === 'pending' || row.status === 'approved';
    if (!allowed) throw decided();

    const reviewNote = body.decision === 'approved' ? null : (body.note ?? null);
    const after = await updateReview(tx, id, {
      status: body.decision,
      reviewedBy: actor.userId,
      reviewedAt: deps.now(),
      reviewNote,
    });
    const key = { participationId: row.participationId, version: row.version };
    await recordAudit(tx, {
      actor,
      action:
        body.decision === 'approved'
          ? 'travel_authorization.approve'
          : 'travel_authorization.request_resubmission',
      entity: ENTITY,
      entityId: id,
      before: { ...key, status: row.status, reviewNote: row.reviewNote },
      after: { ...key, status: after.status, reviewNote: after.reviewNote },
      keyFields: ['participationId', 'version'],
      sensitiveFields: ['reviewNote'],
      ip: meta.ip,
    });
    return versionView(tx, id);
  });
}

/**
 * `GET /travel-authorizations?status=pending`: management and admin; every participation's
 * latest version waiting for review, on events not cancelled, oldest upload first.
 */
export async function reviewQueue(
  deps: TravelAuthorizationsDeps,
  actor: Actor,
): Promise<TravelAuthorizationQueue> {
  if (!can(actor, 'travelAuthorizations.reviewQueue')) throw forbidden();
  const rows = await pendingQueue(deps.db);
  return {
    authorizations: rows.map((row) => ({
      ...toVersion(row),
      event: {
        id: row.eventId,
        title: row.eventTitle,
        startsAt: row.eventStartsAt.toISOString(),
        endsAt: row.eventEndsAt.toISOString(),
      },
      athlete: { id: row.athleteId, name: row.athleteName },
    })),
  };
}

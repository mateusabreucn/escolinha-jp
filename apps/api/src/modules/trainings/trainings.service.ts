import { Readable } from 'node:stream';
import {
  can,
  type Actor,
  type ResultMeasurement,
  type TrainingContent,
  type TrainingReadRef,
} from '@escolinha/shared';
import type { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound, rateLimited } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import type { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import type { FilesApi } from '../files/files.plugin.js';
import { localDay } from '../../lib/rio-verde-date.js';
import { athletesReachedByTraining } from './assignments.repository.js';
import {
  coachIdOfUser,
  contentOf,
  deleteTraining as deleteTrainingRows,
  findTraining,
  hasAssignments,
  hasFeedback,
  insertContent,
  insertTraining,
  isForeignKeyViolation,
  listTrainings as listTrainingRecords,
  lockItemOfTraining,
  lockLinkDisciplines,
  lockTraining,
  replaceContent,
  setItemDiscipline,
  shareLockTraining,
  updateTraining as updateTrainingRow,
  type ContentInput,
  type ItemRow,
  type LinkDiscipline,
  type TrainingRecord,
  type TrainingRow,
} from './trainings.repository.js';
import type {
  createTrainingBodySchema,
  trainingItemSchema,
  trainingListQuerySchema,
  trainingListSchema,
  trainingSchema,
  updateTrainingBodySchema,
} from './trainings.schemas.js';
import type { PdfUpload } from './trainings.upload.js';

export interface TrainingsDeps {
  db: Db;
  /** The clock for "today" in Rio Verde: `inactive` athletes are reached up to today (M5-D9). */
  now: () => Date;
  files: Pick<FilesApi, 'storeUpload'>;
  /** Caps the PDFs read into memory at once (MAX_CONCURRENT_PDF_UPLOADS). */
  pdfSlots: SubmissionSlots;
}

/** What a route passes about the request: the client IP for the audit entry. */
export interface RequestMeta {
  ip: string | null;
}

type TrainingView = z.input<typeof trainingSchema>;
type TrainingItemView = z.input<typeof trainingItemSchema>;

const ENTITY = 'training';
/** Appended to a duplicate's title (M5-D11). */
const COPY_SUFFIX = ' (cópia)';

const trainingNotFound = () => notFound('training_not_found', 'Treino não encontrado.');
const pdfNotFound = () => notFound('pdf_not_found', 'Este treino não tem PDF.');
const coachRoleRequired = () =>
  forbidden('coach_role_required', 'Só quem tem o papel de treinador(a) cria treinos.');
const trainingHasFeedback = () =>
  new HttpError(
    409,
    'training_has_feedback',
    'Este treino já tem respostas de atletas e o conteúdo não pode mais ser alterado. Duplique o treino para editar.',
  );
const trainingItemNotFound = () =>
  notFound('training_item_not_found', 'Exercício não encontrado neste treino.');
const disciplineNotFound = () =>
  new HttpError(400, 'discipline_not_found', 'Prova não encontrada.');
const disciplineInactive = () =>
  new HttpError(409, 'discipline_inactive', 'Esta prova está desativada.');
const disciplineNotLinkable = () =>
  new HttpError(
    400,
    'discipline_not_linkable',
    'Só um exercício que registra resultado pode contar para uma prova individual medida em tempo, distância ou altura.',
  );
const disciplineMeasurementMismatch = () =>
  new HttpError(
    400,
    'discipline_measurement_mismatch',
    'A prova é medida de outro jeito que o resultado deste exercício.',
  );
const trainingInUse = () =>
  new HttpError(
    409,
    'training_in_use',
    'Este treino já está agendado e não pode ser excluído. Exclua os treinos agendados antes.',
  );

// Access

/**
 * The resource `trainings.read` decides on (M5-D5, D9): the training and its owner, plus the
 * athletes the actor acts for (self and linked guardians) that an assignment of this training
 * reaches. Staff and coaches read every training whatever the list holds.
 */
async function readRef(
  db: DbExecutor,
  actor: Actor,
  record: TrainingRecord,
  today: string,
): Promise<TrainingReadRef> {
  const family = [...new Set([...actor.derived.athleteIds, ...actor.derived.guardianOfAthleteIds])];
  return {
    trainingId: record.row.id,
    ownerUserId: record.ownerUserId,
    reachedAthleteIds: await athletesReachedByTraining(db, record.row.id, family, today),
  };
}

/** The training as an owner rule sees it: reach plays no part in writes. */
const ownerRef = (record: TrainingRecord): TrainingReadRef => ({
  trainingId: record.row.id,
  ownerUserId: record.ownerUserId,
  reachedAthleteIds: [],
});

/** "Today" in Rio Verde, from the deps' clock. */
export const todayOf = (deps: Pick<TrainingsDeps, 'now'>): string => localDay(deps.now());

/** Loads the training; 404 when it does not exist or the actor may not read it. */
export async function readableTraining(
  db: DbExecutor,
  actor: Actor,
  id: string,
  today: string,
): Promise<TrainingRecord> {
  const record = await findTraining(db, id);
  if (!record || !can(actor, 'trainings.read', await readRef(db, actor, record, today))) {
    throw trainingNotFound();
  }
  return record;
}

/**
 * `readableTraining` after share-locking the row (DEV-183), for a write that copies the training
 * or points an assignment at it: a content replace or a delete in flight is waited for, and a
 * training deleted meanwhile is a 404, not a foreign key violation further on.
 */
export async function shareLockedReadableTraining(
  tx: DbTransaction,
  actor: Actor,
  id: string,
  today: string,
): Promise<TrainingRecord> {
  if (!(await shareLockTraining(tx, id))) throw trainingNotFound();
  return readableTraining(tx, actor, id, today);
}

type WriteAction = 'trainings.update' | 'trainings.delete' | 'trainings.linkDiscipline';

/** Readable (else 404) and changeable by the actor (else 403). */
async function writableTraining(
  db: DbExecutor,
  actor: Actor,
  id: string,
  action: WriteAction,
  today: string,
): Promise<TrainingRecord> {
  const record = await readableTraining(db, actor, id, today);
  if (!can(actor, action, ownerRef(record))) throw forbidden();
  return record;
}

/**
 * Locks the training row, then loads and checks it, inside `tx`: what is checked is what the
 * write changes, and no assignment or feedback slips in between the check and the write.
 */
async function lockedTraining(
  tx: DbTransaction,
  actor: Actor,
  id: string,
  action: WriteAction,
  today: string,
): Promise<TrainingRecord> {
  if (!(await lockTraining(tx, id))) throw trainingNotFound();
  return writableTraining(tx, actor, id, action, today);
}

/** The content is locked once anyone answered an assignment of the training (M5-D6). */
async function ensureUnlocked(db: DbExecutor, trainingId: string): Promise<void> {
  if (await hasFeedback(db, trainingId)) throw trainingHasFeedback();
}

// Views

/** One training with its content, as `GET /trainings/:id` answers it. */
export async function trainingView(db: DbExecutor, id: string): Promise<TrainingView> {
  const record = await findTraining(db, id);
  if (!record) throw trainingNotFound();
  const [blocks, locked] = await Promise.all([contentOf(db, id), hasFeedback(db, id)]);
  const { row } = record;
  return {
    id: row.id,
    title: row.title,
    goal: row.goal,
    notes: row.notes,
    mode: row.mode,
    owner: { userId: record.ownerUserId, name: record.ownerName },
    sourceTrainingId: row.sourceTrainingId,
    inUse: record.inUse,
    locked,
    pdf: record.pdf,
    blocks: blocks.map((block) => ({
      id: block.id,
      kind: block.kind,
      position: block.position,
      items: block.items.map(itemView),
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function itemView(item: ItemRow): TrainingItemView {
  return {
    id: item.id,
    ...itemFields(item),
    resultMeasurement: resultMeasurementOf(item.resultMeasurement),
  };
}

/** An item's content, without its ids: what a view shows and a duplicate copies. */
function itemFields(item: ItemRow): Omit<ItemRow, 'id' | 'blockId'> {
  return {
    position: item.position,
    exercise: item.exercise,
    sets: item.sets,
    reps: item.reps,
    distance: item.distance,
    target: item.target,
    rest: item.rest,
    notes: item.notes,
    recordsResult: item.recordsResult,
    resultMeasurement: item.resultMeasurement,
    disciplineId: item.disciplineId,
  };
}

/** The column's enum also holds `points`, which its CHECK keeps out of training items (M5-D7). */
function resultMeasurementOf(value: ItemRow['resultMeasurement']): ResultMeasurement | null {
  if (value === 'points') throw new Error('a training item cannot measure points');
  return value;
}

type StoredBlock = Awaited<ReturnType<typeof contentOf>>[number];
type ContentItem = TrainingContent['blocks'][number]['items'][number];

/**
 * The link an item sent without `disciplineId` keeps (M7-D21): the one of the first stored item, not
 * matched yet, in a block of the same kind with the same exercise, distance and measurement. So an
 * editor that does not know the field (the panel before DEV-241) moves or edits other fields of an
 * exercise without losing its link, and never hands a link to another exercise.
 */
function storedLinks(before: readonly StoredBlock[]) {
  const taken = new Set<string>();
  return (kind: StoredBlock['kind'], item: ContentItem): string | null => {
    const match = before
      .filter((block) => block.kind === kind)
      .flatMap((block) => block.items)
      .find(
        (stored) =>
          !taken.has(stored.id) &&
          stored.disciplineId !== null &&
          stored.recordsResult &&
          item.recordsResult &&
          stored.exercise === item.exercise &&
          stored.distance === (item.distance ?? null) &&
          stored.resultMeasurement === (item.resultMeasurement ?? null),
      );
    if (!match) return null;
    taken.add(match.id);
    return match.disciplineId;
  };
}

/**
 * Why `discipline` cannot be the record discipline of an item measuring `measurement` (M7-D21):
 * only an individual discipline measured like the item. `newlyChosen` is false when the item
 * already counts for it, so a link to a discipline deactivated since stays.
 */
function linkProblem(
  discipline: LinkDiscipline | undefined,
  measurement: ItemRow['resultMeasurement'],
  newlyChosen: boolean,
): HttpError | null {
  if (!discipline) return disciplineNotFound();
  if (newlyChosen && !discipline.active) return disciplineInactive();
  if (discipline.kind !== 'individual' || discipline.measurement === 'points') {
    return disciplineNotLinkable();
  }
  if (discipline.measurement !== measurement) return disciplineMeasurementMismatch();
  return null;
}

/**
 * The shared content schema's output as rows to insert. With `before` (a replace), an item sent
 * without `disciplineId` keeps its stored link (`storedLinks`); every discipline sent is checked
 * under a `FOR SHARE` lock, taken after the training's.
 */
async function contentInput(
  tx: DbTransaction,
  content: TrainingContent,
  before: readonly StoredBlock[] = [],
): Promise<ContentInput> {
  const kept = storedLinks(before);
  const items = content.blocks.flatMap((block) =>
    block.items.map((item) => {
      const stored = kept(block.kind, item);
      return {
        item,
        stored,
        disciplineId: item.disciplineId === undefined ? stored : item.disciplineId,
      };
    }),
  );
  const ids = [
    ...new Set(items.flatMap(({ disciplineId }) => (disciplineId ? [disciplineId] : []))),
  ];
  const locked = await lockLinkDisciplines(tx, ids.sort());
  for (const { item, stored } of items) {
    if (item.disciplineId === undefined || item.disciplineId === null) continue;
    const problem = linkProblem(
      locked.get(item.disciplineId),
      item.resultMeasurement ?? null,
      item.disciplineId !== stored,
    );
    if (problem) throw problem;
  }
  let index = 0;
  return {
    blocks: content.blocks.map((block) => ({
      kind: block.kind,
      position: block.position,
      items: block.items.map((item) => ({
        position: item.position,
        exercise: item.exercise,
        sets: item.sets ?? null,
        reps: item.reps ?? null,
        distance: item.distance ?? null,
        target: item.target ?? null,
        rest: item.rest ?? null,
        notes: item.notes ?? null,
        recordsResult: item.recordsResult,
        resultMeasurement: item.resultMeasurement ?? null,
        disciplineId: items[index++]!.disciplineId,
      })),
    })),
  };
}

/** How much content there is: the audit records the shape of a replace, not every exercise. */
function contentSummary(mode: TrainingRow['mode'], content: ContentInput) {
  return {
    mode,
    blockCount: content.blocks.length,
    itemCount: content.blocks.reduce((sum, block) => sum + block.items.length, 0),
  };
}

const fieldsOf = (row: Pick<TrainingRow, 'title' | 'goal' | 'notes'>) => ({
  title: row.title,
  goal: row.goal,
  notes: row.notes,
});

// Reading

export async function listTrainings(
  deps: TrainingsDeps,
  actor: Actor,
  query: z.output<typeof trainingListQuerySchema>,
): Promise<z.input<typeof trainingListSchema>> {
  if (!can(actor, 'trainings.list')) throw forbidden();
  let coachId: string | undefined;
  if (query.mine === 'true') {
    const mine = await coachIdOfUser(deps.db, actor.userId);
    // Staff who do not coach own no trainings.
    if (mine === null) return [];
    coachId = mine;
  }
  const records = await listTrainingRecords(deps.db, {
    search: query.search === '' ? undefined : query.search,
    coachId,
  });
  return records.map((record) => ({
    id: record.row.id,
    title: record.row.title,
    goal: record.row.goal,
    mode: record.row.mode,
    owner: { userId: record.ownerUserId, name: record.ownerName },
    inUse: record.inUse,
    hasPdf: record.pdf !== null,
    updatedAt: record.row.updatedAt.toISOString(),
  }));
}

export async function getTraining(
  deps: TrainingsDeps,
  actor: Actor,
  id: string,
): Promise<TrainingView> {
  await readableTraining(deps.db, actor, id, todayOf(deps));
  return trainingView(deps.db, id);
}

/**
 * `GET /trainings/:id/pdf`: the PDF's file id, for whoever reads the training (M5-D5, D15); 404
 * to anyone else, and 404 `pdf_not_found` when there is none. The route streams it.
 */
export async function trainingPdfFileId(
  deps: TrainingsDeps,
  actor: Actor,
  id: string,
): Promise<string> {
  const { row } = await readableTraining(deps.db, actor, id, todayOf(deps));
  if (row.pdfFileId === null) throw pdfNotFound();
  return row.pdfFileId;
}

// Writing

/** The coach role is checked by `can()`; the profile row comes with the role (M5-D4, D21). */
async function ownerCoachId(db: DbExecutor, actor: Actor): Promise<string> {
  const coachId = await coachIdOfUser(db, actor.userId);
  if (coachId === null) throw coachRoleRequired();
  return coachId;
}

export async function createTraining(
  deps: TrainingsDeps,
  actor: Actor,
  body: z.output<typeof createTrainingBodySchema>,
  meta: RequestMeta,
): Promise<TrainingView> {
  if (!can(actor, 'trainings.create')) throw coachRoleRequired();
  const id = await deps.db.transaction(async (tx) => {
    const coachId = await ownerCoachId(tx, actor);
    const content = await contentInput(tx, body);
    const row = await insertTraining(tx, {
      coachId,
      title: body.title,
      goal: body.goal ?? null,
      notes: body.notes ?? null,
      mode: body.mode,
    });
    await insertContent(tx, row.id, content);
    await recordAudit(tx, {
      actor,
      action: 'training.create',
      entity: ENTITY,
      entityId: row.id,
      after: { ...fieldsOf(row), coachId, ...contentSummary(row.mode, content) },
      ip: meta.ip,
    });
    return row.id;
  });
  return trainingView(deps.db, id);
}

/** Title, goal and notes: allowed after the first answer too (M5-D6). */
export async function updateTraining(
  deps: TrainingsDeps,
  actor: Actor,
  id: string,
  body: z.output<typeof updateTrainingBodySchema>,
  meta: RequestMeta,
): Promise<TrainingView> {
  await deps.db.transaction(async (tx) => {
    const { row } = await lockedTraining(tx, actor, id, 'trainings.update', todayOf(deps));
    const next = {
      title: body.title ?? row.title,
      goal: body.goal === undefined ? row.goal : body.goal,
      notes: body.notes === undefined ? row.notes : body.notes,
    };
    await updateTrainingRow(tx, id, next);
    await recordAudit(tx, {
      actor,
      action: 'training.update',
      entity: ENTITY,
      entityId: id,
      before: fieldsOf(row),
      after: next,
      ip: meta.ip,
    });
  });
  return trainingView(deps.db, id);
}

/**
 * `PUT /trainings/:id/content`: a full replace of mode, blocks and items in one transaction
 * (M5-D6). Under the training's row lock: the permission, then the lock rule, then the record
 * disciplines of the items (M7-D21; an item without the field keeps its stored link), then delete
 * and insert. A feedback committed between the check and the delete would still be refused by the
 * results' foreign keys; that rollback answers the same 409.
 */
export async function putTrainingContent(
  deps: TrainingsDeps,
  actor: Actor,
  id: string,
  body: TrainingContent,
  meta: RequestMeta,
): Promise<TrainingView> {
  try {
    await deps.db.transaction(async (tx) => {
      const { row } = await lockedTraining(tx, actor, id, 'trainings.update', todayOf(deps));
      await ensureUnlocked(tx, id);
      const before = await contentOf(tx, id);
      const content = await contentInput(tx, body, before);
      await replaceContent(tx, id, content);
      await updateTrainingRow(tx, id, { mode: body.mode });
      await recordAudit(tx, {
        actor,
        action: 'training.update',
        entity: ENTITY,
        entityId: id,
        before: contentSummary(row.mode, { blocks: before }),
        after: contentSummary(body.mode, content),
        keyFields: ['mode'],
        ip: meta.ip,
      });
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) throw trainingHasFeedback();
    throw error;
  }
  return trainingView(deps.db, id);
}

/**
 * `PUT /trainings/:id/items/:itemId/discipline` (M7-D21): the discipline an exercise's recorded
 * repetitions count for, or `null` for none. Not prescribed content, so it stays open after the
 * content lock (M5-D6) and changes no answer. The training's editors: staff and the owner (403
 * for a reader, 404 for anyone else). Locks the training `FOR UPDATE`, the item, then the
 * discipline `FOR SHARE`. A link already in place writes nothing. Audited
 * `training_item.discipline_link` with before and after.
 */
export async function linkItemDiscipline(
  deps: TrainingsDeps,
  actor: Actor,
  trainingId: string,
  itemId: string,
  disciplineId: string | null,
  meta: RequestMeta,
): Promise<TrainingItemView> {
  return deps.db.transaction(async (tx) => {
    await lockedTraining(tx, actor, trainingId, 'trainings.linkDiscipline', todayOf(deps));
    const item = await lockItemOfTraining(tx, trainingId, itemId);
    if (!item) throw trainingItemNotFound();
    if (disciplineId !== null) {
      if (!item.recordsResult) throw disciplineNotLinkable();
      const locked = await lockLinkDisciplines(tx, [disciplineId]);
      const problem = linkProblem(
        locked.get(disciplineId),
        item.resultMeasurement,
        disciplineId !== item.disciplineId,
      );
      if (problem) throw problem;
    }
    if (disciplineId === item.disciplineId) return itemView(item);
    await setItemDiscipline(tx, itemId, disciplineId);
    await recordAudit(tx, {
      actor,
      action: 'training_item.discipline_link',
      entity: ENTITY,
      entityId: trainingId,
      before: { itemId, disciplineId: item.disciplineId },
      after: { itemId, disciplineId },
      keyFields: ['itemId'],
      ip: meta.ip,
    });
    return itemView({ ...item, disciplineId });
  });
}

/**
 * `PUT /trainings/:id/pdf` (M5-D15). The PDF is content: refused once answered (M5-D6). Checked
 * before the body is read, then again under the row lock before anything is stored.
 */
export async function putTrainingPdf(
  deps: TrainingsDeps,
  actor: Actor,
  id: string,
  readPdf: () => Promise<PdfUpload>,
  meta: RequestMeta,
): Promise<TrainingView> {
  await writableTraining(deps.db, actor, id, 'trainings.update', todayOf(deps));
  await ensureUnlocked(deps.db, id);
  // Taken after the checks (a 429 never stands in for a 404) and freed whatever happens next.
  if (!deps.pdfSlots.tryAcquire()) throw rateLimited();
  try {
    // Read before the transaction: a slow upload never holds a connection or a row lock.
    const pdf = await readPdf();
    await deps.db.transaction(async (tx) => {
      const { row } = await lockedTraining(tx, actor, id, 'trainings.update', todayOf(deps));
      await ensureUnlocked(tx, id);
      const stored = await deps.files.storeUpload(
        tx,
        { file: Readable.from(pdf.bytes), filename: pdf.filename },
        { kind: 'training_pdf', uploadedBy: actor.userId },
      );
      await updateTrainingRow(tx, id, { pdfFileId: stored.id });
      await recordAudit(tx, {
        actor,
        action: 'training.update',
        entity: ENTITY,
        entityId: id,
        before: { pdfFileId: row.pdfFileId },
        after: { pdfFileId: stored.id },
        ip: meta.ip,
      });
    });
  } finally {
    deps.pdfSlots.release();
  }
  return trainingView(deps.db, id);
}

/**
 * Copies a training the actor reads into a new one the actor owns (M5-D11), inside `tx`, and
 * audits it as `training.duplicate`, under a share lock on the source (DEV-183: a content replace
 * or a delete in flight is waited for, so the copy never has blocks without their items): title with " (cópia)", goal, notes, mode, blocks, items and
 * the same PDF file; never assignments or feedback. Customize (M5-D10) runs it inside its own
 * transaction. Answers the copy's id.
 */
export async function duplicateIn(
  tx: DbTransaction,
  actor: Actor,
  id: string,
  meta: RequestMeta,
  today: string,
): Promise<string> {
  const source = await shareLockedReadableTraining(tx, actor, id, today);
  if (!can(actor, 'trainings.duplicate', ownerRef(source))) throw coachRoleRequired();
  const coachId = await ownerCoachId(tx, actor);
  const blocks = await contentOf(tx, id);
  const copy = await insertTraining(tx, {
    coachId,
    title: `${source.row.title}${COPY_SUFFIX}`,
    goal: source.row.goal,
    notes: source.row.notes,
    mode: source.row.mode,
    pdfFileId: source.row.pdfFileId,
    sourceTrainingId: source.row.id,
  });
  await insertContent(tx, copy.id, {
    blocks: blocks.map((block) => ({
      kind: block.kind,
      position: block.position,
      items: block.items.map(itemFields),
    })),
  });
  await recordAudit(tx, {
    actor,
    action: 'training.duplicate',
    entity: ENTITY,
    entityId: copy.id,
    after: { sourceTrainingId: source.row.id, title: copy.title, coachId },
    ip: meta.ip,
  });
  return copy.id;
}

/** `POST /trainings/:id/duplicate` (M5-D11). The acting coach owns the copy. */
export async function duplicateTraining(
  deps: TrainingsDeps,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<TrainingView> {
  const copyId = await deps.db.transaction((tx) => duplicateIn(tx, actor, id, meta, todayOf(deps)));
  return trainingView(deps.db, copyId);
}

/** `DELETE /trainings/:id`: only with no assignments, else 409 `training_in_use` (M5-D19). */
export async function deleteTraining(
  deps: TrainingsDeps,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  await deps.db.transaction(async (tx) => {
    const { row } = await lockedTraining(tx, actor, id, 'trainings.delete', todayOf(deps));
    if (await hasAssignments(tx, id)) throw trainingInUse();
    const unlinked = await deleteTrainingRows(tx, id);
    // Each copy lost its source link: that is a change to the copy, so it has its own entry.
    for (const copyId of unlinked) {
      await recordAudit(tx, {
        actor,
        action: 'training.update',
        entity: ENTITY,
        entityId: copyId,
        before: { sourceTrainingId: id },
        after: { sourceTrainingId: null },
        keyFields: ['sourceTrainingId'],
        ip: meta.ip,
      });
    }
    await recordAudit(tx, {
      actor,
      action: 'training.delete',
      entity: ENTITY,
      entityId: id,
      before: { ...fieldsOf(row), mode: row.mode, coachId: row.coachId },
      ip: meta.ip,
    });
  });
}

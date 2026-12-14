import { Readable } from 'node:stream';
import { can, formatProtocol, type Actor, type EnrollmentForm } from '@escolinha/shared';
import { fileTypeFromBuffer } from 'file-type';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import type { FilesApi } from '../files/files.plugin.js';
import { isAllowedType, ruleFor, typeNotAllowedMessage } from '../files/files.rules.js';
import { localDay, localYear } from '../../lib/rio-verde-date.js';
import { invitePersonLogin, isUniqueViolation, loginFacts } from '../users/users.service.js';
import { planApproval, type ApprovalPlan, type PersonPlan } from './enrollments.approval.js';
import { sensitivePaths, snapshotPaths } from './enrollments.audit.js';
import {
  activeEnrollmentDocumentTypes,
  activeEnrollmentTypeIds,
  activeModalities,
  activeModalitiesByIds,
  findEnrollment,
  insertAthlete,
  insertAthleteDocument,
  insertAthleteModalities,
  insertEnrollment,
  insertGuardianLink,
  fillPersonFields,
  insertPerson,
  insertSocioeconomic,
  isEnrollmentFile,
  linkEnrollmentFile,
  listEnrollmentFiles,
  listEnrollments as listEnrollmentRows,
  lockApprovals,
  lockEnrollment,
  nextProtocolNumber,
  nextRegistrationNumber,
  OPEN_STATUSES,
  peopleByCpfs,
  updateEnrollment,
  type EnrollmentFileRow,
  type EnrollmentRow,
  type EnrollmentStatus,
  type PersonFill,
} from './enrollments.repository.js';
import {
  enrollmentFormDataSchema,
  type approvalPreviewSchema,
  type enrollmentApprovalSchema,
  type enrollmentDetailSchema,
  type enrollmentListQuerySchema,
  type enrollmentListSchema,
  type enrollmentOptionsSchema,
  type StoredEnrollmentForm,
} from './enrollments.schemas.js';

/** What the routes pass about the request: the client IP for the row and the audit entry. */
export interface RequestMeta {
  ip: string | null;
}

/** The module's dependencies, passed from `app.ts` through the routes' plugin options. */
export interface EnrollmentsDeps {
  db: Db;
  files: Pick<FilesApi, 'storeUpload'>;
  now: () => Date;
  /** `enrollmentFormSchema` on the same clock as `now`. */
  formSchema: z.ZodType<EnrollmentForm>;
}

type EnrollmentDetail = z.input<typeof enrollmentDetailSchema>;

const ENTITY = 'enrollments';
const VALIDATION_MESSAGE = 'Dados inválidos. Revise os campos e tente novamente.';

/** The same 400 as any invalid body: a bot learns nothing about which check refused it. */
export const invalidSubmission = () => new HttpError(400, 'validation_failed', VALIDATION_MESSAGE);
const invalidDocumentType = () =>
  new HttpError(400, 'invalid_document_type', 'Tipo de documento inválido. Escolha um da lista.');
const enrollmentNotFound = () => notFound('not_found', 'Inscrição não encontrada.');
const notAwaitingReview = () =>
  new HttpError(409, 'invalid_status', 'Esta inscrição não está mais aguardando análise.');
const alreadyDecided = () =>
  new HttpError(
    409,
    'invalid_status',
    'Esta inscrição já foi decidida e não pode mais ser alterada.',
  );

// Public form

export async function enrollmentOptions(db: Db): Promise<z.input<typeof enrollmentOptionsSchema>> {
  const [modalityRows, documentTypes] = await Promise.all([
    activeModalities(db),
    activeEnrollmentDocumentTypes(db),
  ]);
  const modalities = modalityRows
    .filter((row) => row.parentId === null)
    .map((parent) => ({
      id: parent.id,
      name: parent.name,
      children: modalityRows
        .filter((row) => row.parentId === parent.id)
        .map(({ id, name }) => ({ id, name })),
    }));
  return { modalities, documentTypes };
}

/** One file of a public submission, already read within the limits by the route. */
export interface SubmittedDocument {
  documentTypeId: string;
  filename: string;
  bytes: Buffer;
}

export interface Submission {
  /** The `snapshot` part, parsed from JSON, not yet validated. */
  snapshot: unknown;
  documents: SubmittedDocument[];
}

const documentTypeIdsSchema = z.array(z.uuid());

/**
 * Validates every part, then stores the enrollment, its files and their links in one transaction
 * (M4-D2, D3, D13). Each check runs before anything is written, so a refusal stores nothing: no
 * row, no protocol number, no object. The answer is the same whether or not the CPF or email is
 * already known (M4-D12). Public route: no permission check.
 */
export async function submitEnrollment(
  deps: EnrollmentsDeps,
  submission: Submission,
  meta: RequestMeta,
): Promise<{ protocol: string }> {
  const parsed = deps.formSchema.safeParse(submission.snapshot);
  // Never log or echo the issues: they can quote health or socioeconomic values.
  if (!parsed.success) throw invalidSubmission();
  const form = parsed.data;

  const typeIds = submission.documents.map((document) => document.documentTypeId);
  if (!documentTypeIdsSchema.safeParse(typeIds).success) throw invalidDocumentType();
  const activeTypes = await activeEnrollmentTypeIds(deps.db, [...new Set(typeIds)]);
  if (typeIds.some((id) => !activeTypes.has(id))) throw invalidDocumentType();

  // storeUpload checks the type again, but only after earlier files reached the bucket: checking
  // every file first means a refused submission leaves no object behind.
  const rule = ruleFor('enrollment_document');
  for (const document of submission.documents) {
    const detected = await fileTypeFromBuffer(document.bytes);
    if (!isAllowedType(rule, detected?.mime)) {
      throw new HttpError(400, 'file_type_not_allowed', typeNotAllowedMessage(rule));
    }
  }

  const submittedAt = deps.now();
  return deps.db.transaction(async (tx) => {
    const protocol = formatProtocol(localYear(submittedAt), await nextProtocolNumber(tx));
    const enrollment = await insertEnrollment(tx, {
      protocol,
      status: 'pending',
      formData: form,
      submittedAt,
      submittedIp: meta.ip,
    });
    for (const document of submission.documents) {
      const stored = await deps.files.storeUpload(
        tx,
        { file: Readable.from(document.bytes), filename: document.filename },
        { kind: 'enrollment_document', uploadedBy: null },
      );
      await linkEnrollmentFile(tx, {
        enrollmentId: enrollment.id,
        fileId: stored.id,
        documentTypeId: document.documentTypeId,
      });
    }
    // The snapshot itself stays in the row: the audit entry records the event, not the data.
    await recordAudit(tx, {
      actor: null,
      action: 'enrollment.submit',
      entity: ENTITY,
      entityId: enrollment.id,
      after: { protocol, status: 'pending', documents: submission.documents.length },
      ip: meta.ip,
      sensitiveFields: [],
    });
    return { protocol };
  });
}

// Queue

function toDetail(
  row: EnrollmentRow,
  possibleDuplicate: boolean,
  files: EnrollmentDetail['files'],
): EnrollmentDetail {
  return {
    id: row.id,
    protocol: row.protocol,
    status: row.status,
    submittedAt: row.submittedAt.toISOString(),
    possibleDuplicate,
    formData: row.formData as EnrollmentDetail['formData'],
    reviewedBy: row.reviewedBy,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    rejectionReason: row.rejectionReason,
    athleteId: row.athleteId,
    files,
  };
}

async function detailOf(db: Db, id: string): Promise<EnrollmentDetail> {
  const row = await findEnrollment(db, id);
  if (!row) throw enrollmentNotFound();
  return toDetail(row, row.possibleDuplicate, await listEnrollmentFiles(db, id));
}

export async function listEnrollments(
  db: Db,
  actor: Actor,
  query: z.output<typeof enrollmentListQuerySchema>,
): Promise<z.input<typeof enrollmentListSchema>> {
  if (!can(actor, 'enrollments.list')) throw forbidden();
  const { rows, total } = await listEnrollmentRows(db, {
    status: query.status,
    search: query.search === '' ? undefined : query.search,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
  return {
    enrollments: rows.map((row) => ({ ...row, submittedAt: row.submittedAt.toISOString() })),
    page: query.page,
    pageSize: query.pageSize,
    total,
  };
}

export async function getEnrollment(db: Db, actor: Actor, id: string): Promise<EnrollmentDetail> {
  if (!can(actor, 'enrollments.read')) throw forbidden();
  return detailOf(db, id);
}

/**
 * Allows a download only when the file is linked to this enrollment in `enrollment_files`
 * (M4-D21), never from `files.kind`. Another enrollment's file answers 404. The caller streams it.
 */
export async function authorizeEnrollmentFile(
  db: Db,
  actor: Actor,
  enrollmentId: string,
  fileId: string,
): Promise<void> {
  if (!can(actor, 'enrollments.read')) throw forbidden();
  if (!(await isEnrollmentFile(db, enrollmentId, fileId))) {
    throw notFound('not_found', 'Arquivo não encontrado.');
  }
}

/** Locks the enrollment, checks its status and applies `change`, all in one transaction. */
async function transition(
  db: Db,
  id: string,
  allowed: EnrollmentStatus[],
  refusal: () => HttpError,
  change: (tx: DbTransaction, row: EnrollmentRow) => Promise<void>,
): Promise<EnrollmentDetail> {
  await db.transaction(async (tx) => {
    const row = await lockEnrollment(tx, id);
    if (!row) throw enrollmentNotFound();
    if (!allowed.includes(row.status)) throw refusal();
    await change(tx, row);
  });
  return detailOf(db, id);
}

/**
 * Keeps legacy `imageConsent`/`dataConsent` fields when staff edits a pre-change enrollment so
 * fixing a typo never turns a stored refusal into `agreementAccepted: true`.
 */
function preserveLegacyConsent(existing: unknown, incoming: EnrollmentForm): StoredEnrollmentForm {
  if (typeof existing !== 'object' || existing === null) return incoming;
  const stored = existing as Record<string, unknown>;
  const hasLegacy =
    stored.agreementAccepted === undefined &&
    (typeof stored.imageConsent === 'boolean' || typeof stored.dataConsent === 'boolean');
  if (!hasLegacy) return incoming;

  return {
    athlete: incoming.athlete,
    address: incoming.address,
    school: incoming.school,
    health: incoming.health,
    emergencyContact: incoming.emergencyContact,
    sizes: incoming.sizes,
    modalityIds: incoming.modalityIds,
    guardians: incoming.guardians,
    socioeconomic: incoming.socioeconomic,
    ...(typeof stored.imageConsent === 'boolean' ? { imageConsent: stored.imageConsent } : {}),
    ...(typeof stored.dataConsent === 'boolean' ? { dataConsent: stored.dataConsent } : {}),
  };
}

/** Replaces the snapshot while `pending` or `in_review` (M4-D11), audited by field path (M4-D19). */
export function updateEnrollmentSnapshot(
  db: Db,
  actor: Actor,
  id: string,
  form: EnrollmentForm,
  meta: RequestMeta,
): Promise<EnrollmentDetail> {
  if (!can(actor, 'enrollments.update')) return Promise.reject(forbidden());
  return transition(db, id, OPEN_STATUSES, alreadyDecided, async (tx, row) => {
    const nextForm = preserveLegacyConsent(row.formData, form);
    await updateEnrollment(tx, id, { formData: nextForm });
    const before = snapshotPaths(row.formData);
    const after = snapshotPaths(nextForm);
    await recordAudit(tx, {
      actor,
      action: 'enrollment.update',
      entity: ENTITY,
      entityId: id,
      before,
      after,
      ip: meta.ip,
      sensitiveFields: sensitivePaths(before, after),
    });
  });
}

export function startReview(
  db: Db,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<EnrollmentDetail> {
  if (!can(actor, 'enrollments.review')) return Promise.reject(forbidden());
  return transition(db, id, ['pending'], notAwaitingReview, async (tx, row) => {
    await updateEnrollment(tx, id, { status: 'in_review' });
    await recordAudit(tx, {
      actor,
      action: 'enrollment.start_review',
      entity: ENTITY,
      entityId: id,
      before: { status: row.status },
      after: { status: 'in_review' },
      ip: meta.ip,
      sensitiveFields: [],
    });
  });
}

/** Rejects from `pending` or `in_review` with a reason. No email to the family (M4-D11). */
export function rejectEnrollment(
  db: Db,
  actor: Actor,
  id: string,
  reason: string,
  meta: RequestMeta,
): Promise<EnrollmentDetail> {
  if (!can(actor, 'enrollments.review')) return Promise.reject(forbidden());
  return transition(db, id, OPEN_STATUSES, alreadyDecided, async (tx, row) => {
    await updateEnrollment(tx, id, {
      status: 'rejected',
      rejectionReason: reason,
      reviewedBy: actor.userId,
      reviewedAt: new Date(),
    });
    await recordAudit(tx, {
      actor,
      action: 'enrollment.reject',
      entity: ENTITY,
      entityId: id,
      before: { status: row.status, rejectionReason: row.rejectionReason },
      after: { status: 'rejected', rejectionReason: reason },
      ip: meta.ip,
      sensitiveFields: [],
    });
  });
}

// Approval (M4-7: M4-D3, D8, D9, D10)

/** Health and socioeconomic fields of `athlete.create`: names only in the audit (M4-D19). */
const ATHLETE_SENSITIVE_FIELDS = [
  'bloodType',
  'allergies',
  'medicalNotes',
  'familyIncomeRange',
  'householdSize',
  'schoolType',
  'socialProgram',
];

/** A unique index refused a row another request created meanwhile (a login from `POST /users`). */
const approvalConflict = () =>
  new HttpError(
    409,
    'approval_conflict',
    'Os dados mudaram durante a aprovação. Abra a prévia de novo e tente outra vez.',
  );

/** The stored snapshot, read back with the queue's schema; a row that fails it is a server bug. */
function storedForm(row: EnrollmentRow): StoredEnrollmentForm {
  return enrollmentFormDataSchema.parse(row.formData);
}

/** Loads what the plan needs (people by CPF, their logins, the form's emails) and plans. */
async function loadPlan(
  db: DbExecutor,
  form: StoredEnrollmentForm,
  today: string,
): Promise<ApprovalPlan> {
  const cpfs = [form.athlete.cpf, ...form.guardians.map((guardian) => guardian.cpf)];
  const stored = await peopleByCpfs(db, cpfs);
  const emails = [form.athlete.email, ...form.guardians.map((guardian) => guardian.email)].filter(
    (email): email is string => email !== undefined,
  );
  const logins = await loginFacts(
    db,
    stored.map((person) => person.id),
    emails,
  );
  return planApproval(
    form,
    {
      peopleByCpf: new Map(stored.map((person) => [person.cpf ?? '', person])),
      loginEmailByPerson: logins.emailByPerson,
      loginPersonByEmail: logins.personByEmail,
    },
    today,
  );
}

/**
 * The enrollment's files as the versions they become in the athlete's folder. The athlete is new,
 * so the first file of a type is version 1; a second file of the same type is version 2, in the
 * order the queue lists them.
 */
function documentVersions(files: EnrollmentFileRow[]) {
  const versions = new Map<string, number>();
  return files.map((file) => {
    const version = (versions.get(file.documentTypeId) ?? 0) + 1;
    versions.set(file.documentTypeId, version);
    return {
      fileId: file.id,
      documentTypeId: file.documentTypeId,
      documentTypeName: file.documentTypeName,
      version,
    };
  });
}

function personPreview(plan: PersonPlan) {
  return {
    fullName: plan.fullName,
    match: plan.existing ? ('existing' as const) : ('new' as const),
    personId: plan.existing?.id ?? null,
    differences: plan.differences,
    login: plan.login,
  };
}

async function openEnrollment(db: DbExecutor, id: string): Promise<EnrollmentRow> {
  const row = await findEnrollment(db, id);
  if (!row) throw enrollmentNotFound();
  if (!OPEN_STATUSES.includes(row.status)) throw alreadyDecided();
  return row;
}

/**
 * `GET /enrollments/:id/approval-preview`: for the athlete and each guardian, the existing person
 * a CPF matches (and how the form differs from it) or a new one, the login outcome, and every
 * problem that blocks the approval. Writes nothing. Staff only, so it may say which CPFs are known.
 */
export async function approvalPreview(
  deps: Pick<EnrollmentsDeps, 'db' | 'now'>,
  actor: Actor,
  id: string,
): Promise<z.input<typeof approvalPreviewSchema>> {
  if (!can(actor, 'enrollments.review')) throw forbidden();
  const row = await openEnrollment(deps.db, id);
  const form = storedForm(row);
  const plan = await loadPlan(deps.db, form, localDay(deps.now()));
  return {
    enrollmentId: row.id,
    athlete: { ...personPreview(plan.athlete), minor: plan.athlete.minor },
    guardians: plan.guardians.map((guardian) => ({
      ...personPreview(guardian),
      relationship: guardian.relationship,
      isPrimary: guardian.isPrimary,
    })),
    modalities: await activeModalitiesByIds(deps.db, form.modalityIds),
    documents: documentVersions(await listEnrollmentFiles(deps.db, row.id)),
    blockingProblems: plan.blockingProblems,
  };
}

/**
 * The matched person's id, or a new person from the form, audited as `person.create`. A matched
 * person is not overwritten (M4-D8), except that a stored null birth date or sex is filled from
 * the form (M4-D27), audited as `person.update`: without a birth date a person counts as a minor.
 */
async function personFor(
  tx: DbTransaction,
  plan: PersonPlan,
  actor: Actor,
  meta: RequestMeta,
): Promise<string> {
  if (plan.existing) {
    const { id, birthDate, sex } = plan.existing;
    const { newPerson } = plan;
    const fill: PersonFill = {};
    if (birthDate === null && newPerson.birthDate !== null) fill.birthDate = newPerson.birthDate;
    if (sex === null && newPerson.sex !== null) fill.sex = newPerson.sex as PersonFill['sex'];
    if (Object.keys(fill).length > 0) {
      await fillPersonFields(tx, id, fill);
      await recordAudit(tx, {
        actor,
        action: 'person.update',
        entity: 'person',
        entityId: id,
        before: Object.fromEntries(Object.keys(fill).map((field) => [field, null])),
        after: fill,
        ip: meta.ip,
      });
    }
    return id;
  }
  const personId = await insertPerson(tx, plan.newPerson);
  await recordAudit(tx, {
    actor,
    action: 'person.create',
    entity: 'person',
    entityId: personId,
    after: { fullName: plan.fullName },
    ip: meta.ip,
  });
  return personId;
}

/**
 * `POST /enrollments/:id/approve`, in one transaction: approvals are serialized and the
 * enrollment row locked, so a second approval of the same enrollment waits and then answers 409
 * `invalid_status`. The plan is made again inside the transaction; any blocking problem answers
 * 409 with its code before anything is written. Then: people matched or created (an existing
 * person is never overwritten), the athlete with the next registration number, modalities started
 * today, the socioeconomic row, guardian links (the first one primary), invites (M4-D9), the
 * enrollment's files as the athlete's documents (M4-D3) and the enrollment `approved`, each step
 * audited in the same transaction.
 */
export async function approveEnrollment(
  deps: Pick<EnrollmentsDeps, 'db' | 'now'>,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<z.input<typeof enrollmentApprovalSchema>> {
  if (!can(actor, 'enrollments.review')) throw forbidden();
  const now = deps.now();
  const today = localDay(now);

  let approved: { athleteId: string; registrationNumber: number };
  try {
    approved = await deps.db.transaction(async (tx) => {
      await lockApprovals(tx);
      const row = await lockEnrollment(tx, id);
      if (!row) throw enrollmentNotFound();
      if (!OPEN_STATUSES.includes(row.status)) throw alreadyDecided();
      const form = storedForm(row);
      const plan = await loadPlan(tx, form, today);
      const [blocking] = plan.blockingProblems;
      if (blocking) throw new HttpError(409, blocking.code, blocking.message);

      const athletePersonId = await personFor(tx, plan.athlete, actor, meta);
      const registrationNumber = await nextRegistrationNumber(tx);
      const { school, health, emergencyContact, sizes, socioeconomic } = form;
      const imageConsent = form.agreementAccepted ? true : (form.imageConsent ?? false);
      const athleteId = await insertAthlete(tx, {
        personId: athletePersonId,
        registrationNumber,
        schoolName: school.name ?? null,
        schoolGrade: school.grade ?? null,
        bloodType: health.bloodType ?? null,
        allergies: health.allergies ?? null,
        medicalNotes: health.medicalNotes ?? null,
        emergencyContactName: emergencyContact.name,
        emergencyContactPhone: emergencyContact.phone,
        shirtSize: sizes.shirt ?? null,
        shortsSize: sizes.shorts ?? null,
        shoeSize: sizes.shoe ?? null,
        imageConsent,
        imageConsentAt: imageConsent ? now : null,
        status: 'active',
        enrolledAt: today,
      });
      const modalityIds = (await activeModalitiesByIds(tx, form.modalityIds)).map(
        (modality) => modality.id,
      );
      await insertAthleteModalities(tx, athleteId, modalityIds, today);
      const socioeconomicValues = {
        familyIncomeRange: socioeconomic.familyIncomeRange ?? null,
        householdSize: socioeconomic.householdSize ?? null,
        schoolType: socioeconomic.schoolType ?? null,
        socialProgram: socioeconomic.socialProgram ?? null,
      };
      await insertSocioeconomic(tx, { athleteId, ...socioeconomicValues });
      await recordAudit(tx, {
        actor,
        action: 'athlete.create',
        entity: 'athlete',
        entityId: athleteId,
        after: {
          personId: athletePersonId,
          registrationNumber,
          enrollmentId: row.id,
          status: 'active',
          enrolledAt: today,
          schoolName: school.name ?? null,
          schoolGrade: school.grade ?? null,
          bloodType: health.bloodType ?? null,
          allergies: health.allergies ?? null,
          medicalNotes: health.medicalNotes ?? null,
          shirtSize: sizes.shirt ?? null,
          shortsSize: sizes.shorts ?? null,
          shoeSize: sizes.shoe ?? null,
          imageConsent,
          modalityIds,
          ...socioeconomicValues,
        },
        ip: meta.ip,
        sensitiveFields: ATHLETE_SENSITIVE_FIELDS,
      });

      const invites: { personId: string; plan: PersonPlan }[] = [
        { personId: athletePersonId, plan: plan.athlete },
      ];
      for (const guardian of plan.guardians) {
        const guardianPersonId = await personFor(tx, guardian, actor, meta);
        await insertGuardianLink(tx, {
          athleteId,
          guardianPersonId,
          relationship: guardian.relationship,
          isPrimary: guardian.isPrimary,
        });
        await recordAudit(tx, {
          actor,
          action: 'guardian.link',
          entity: 'athlete_guardian',
          entityId: athleteId,
          after: {
            guardianPersonId,
            relationship: guardian.relationship,
            isPrimary: guardian.isPrimary,
          },
          ip: meta.ip,
        });
        invites.push({ personId: guardianPersonId, plan: guardian });
      }

      for (const { personId, plan: person } of invites) {
        if (person.login.outcome !== 'will_invite' || person.login.email === null) continue;
        await invitePersonLogin(
          tx,
          { personId, email: person.login.email, fullName: person.fullName },
          actor,
          meta,
        );
      }

      for (const document of documentVersions(await listEnrollmentFiles(tx, row.id))) {
        const documentId = await insertAthleteDocument(tx, {
          athleteId,
          enrollmentId: row.id,
          documentTypeId: document.documentTypeId,
          fileId: document.fileId,
          version: document.version,
          status: 'pending',
          uploadedBy: null,
        });
        await recordAudit(tx, {
          actor,
          action: 'document.upload',
          entity: 'athlete_document',
          entityId: documentId,
          after: {
            athleteId,
            documentTypeId: document.documentTypeId,
            fileId: document.fileId,
            version: document.version,
            enrollmentId: row.id,
          },
          ip: meta.ip,
        });
      }

      await updateEnrollment(tx, row.id, {
        status: 'approved',
        athleteId,
        reviewedBy: actor.userId,
        reviewedAt: now,
      });
      await recordAudit(tx, {
        actor,
        action: 'enrollment.approve',
        entity: ENTITY,
        entityId: row.id,
        before: { status: row.status, athleteId: null },
        after: { status: 'approved', athleteId },
        ip: meta.ip,
      });
      return { athleteId, registrationNumber };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw approvalConflict();
    throw error;
  }
  return { ...approved, enrollment: await detailOf(deps.db, id) };
}

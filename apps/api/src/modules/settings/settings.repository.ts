import { eq } from 'drizzle-orm';
import { files, foundationSettings } from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

/** The single row's id (`foundation_settings_single_row`). */
const ROW_ID = 1;

export interface AttendanceSettingsRow {
  lowAttendanceThreshold: number;
  lowAttendanceMinDays: number;
  noticeEmail: string | null;
}

const columns = {
  lowAttendanceThreshold: foundationSettings.lowAttendanceThreshold,
  lowAttendanceMinDays: foundationSettings.lowAttendanceMinDays,
  noticeEmail: foundationSettings.noticeEmail,
};

/** The attendance columns of the foundation row; undefined when the seed never wrote it. */
export async function findAttendanceSettings(
  db: DbExecutor,
): Promise<AttendanceSettingsRow | undefined> {
  const [row] = await db
    .select(columns)
    .from(foundationSettings)
    .where(eq(foundationSettings.id, ROW_ID));
  return row;
}

/**
 * The attendance columns, locked for update until the transaction ends. The row is created with
 * the column defaults first when it is missing, so two updates at once never both insert.
 */
export async function lockAttendanceSettings(tx: DbTransaction): Promise<AttendanceSettingsRow> {
  await tx.insert(foundationSettings).values({ id: ROW_ID }).onConflictDoNothing();
  const [row] = await tx
    .select(columns)
    .from(foundationSettings)
    .where(eq(foundationSettings.id, ROW_ID))
    .for('update');
  if (!row) throw new Error('foundation settings row is missing after its insert');
  return row;
}

export async function updateAttendanceSettings(
  tx: DbTransaction,
  values: Partial<AttendanceSettingsRow>,
): Promise<AttendanceSettingsRow> {
  const [row] = await tx
    .update(foundationSettings)
    .set(values)
    .where(eq(foundationSettings.id, ROW_ID))
    .returning(columns);
  if (!row) throw new Error('foundation settings update returned nothing');
  return row;
}

export interface CompetitionSettingsRow {
  cbatClubCode: string | null;
  cbatClubAcronym: string | null;
  travelAuthorizationTemplateFileId: string | null;
}

const competitionColumns = {
  cbatClubCode: foundationSettings.cbatClubCode,
  cbatClubAcronym: foundationSettings.cbatClubAcronym,
  travelAuthorizationTemplateFileId: foundationSettings.travelAuthorizationTemplateFileId,
};

/** The competition columns with the template's name and upload time; undefined without the row. */
export async function findCompetitionSettings(db: DbExecutor) {
  const [row] = await db
    .select({
      ...competitionColumns,
      templateName: files.originalName,
      templateUploadedAt: files.createdAt,
    })
    .from(foundationSettings)
    .leftJoin(files, eq(files.id, foundationSettings.travelAuthorizationTemplateFileId))
    .where(eq(foundationSettings.id, ROW_ID));
  return row;
}

/** The competition columns, locked for update; the row is created first when missing. */
export async function lockCompetitionSettings(tx: DbTransaction): Promise<CompetitionSettingsRow> {
  await tx.insert(foundationSettings).values({ id: ROW_ID }).onConflictDoNothing();
  const [row] = await tx
    .select(competitionColumns)
    .from(foundationSettings)
    .where(eq(foundationSettings.id, ROW_ID))
    .for('update');
  if (!row) throw new Error('foundation settings row is missing after its insert');
  return row;
}

export async function updateCompetitionSettings(
  tx: DbTransaction,
  values: Partial<CompetitionSettingsRow>,
): Promise<CompetitionSettingsRow> {
  const [row] = await tx
    .update(foundationSettings)
    .set(values)
    .where(eq(foundationSettings.id, ROW_ID))
    .returning(competitionColumns);
  if (!row) throw new Error('foundation settings update returned nothing');
  return row;
}

export interface FoundationSettingsRow {
  name: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
}

const foundationColumns = {
  name: foundationSettings.name,
  address: foundationSettings.address,
  phone: foundationSettings.phone,
  email: foundationSettings.email,
};

/** The public foundation contact columns (never CNPJ); undefined when the row is missing. */
export async function findFoundationSettings(
  db: DbExecutor,
): Promise<FoundationSettingsRow | undefined> {
  const [row] = await db
    .select(foundationColumns)
    .from(foundationSettings)
    .where(eq(foundationSettings.id, ROW_ID));
  return row;
}

/** The foundation contact columns, locked for update; the row is created first when missing. */
export async function lockFoundationSettings(tx: DbTransaction): Promise<FoundationSettingsRow> {
  await tx.insert(foundationSettings).values({ id: ROW_ID }).onConflictDoNothing();
  const [row] = await tx
    .select(foundationColumns)
    .from(foundationSettings)
    .where(eq(foundationSettings.id, ROW_ID))
    .for('update');
  if (!row) throw new Error('foundation settings row is missing after its insert');
  return row;
}

export async function updateFoundationSettings(
  tx: DbTransaction,
  values: Partial<FoundationSettingsRow>,
): Promise<FoundationSettingsRow> {
  const [row] = await tx
    .update(foundationSettings)
    .set(values)
    .where(eq(foundationSettings.id, ROW_ID))
    .returning(foundationColumns);
  if (!row) throw new Error('foundation settings update returned nothing');
  return row;
}

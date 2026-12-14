import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { sitePartners, siteRaces, siteSettings } from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

// The only file of the site module that touches the site tables (M9 spec §6).

export type SiteSettingsRow = typeof siteSettings.$inferSelect;
export type SiteSettingsValues = Partial<typeof siteSettings.$inferInsert>;
export type SiteRaceRow = typeof siteRaces.$inferSelect;
export type SiteRaceValues = typeof siteRaces.$inferInsert;
export type SitePartnerRow = typeof sitePartners.$inferSelect;
export type SitePartnerKindValue = SitePartnerRow['kind'];

/** Serializes every partner write, so two creates or moves never pick the same position. */
const PARTNERS_LOCK = 7_309_001;

// ---- settings -------------------------------------------------------------------------------

/**
 * The single settings row, created with `defaultYear` when the seed never ran, and locked until
 * the transaction ends. Every settings write and every year copy goes through it.
 */
export async function lockSettings(
  tx: DbTransaction,
  defaultYear: number,
): Promise<SiteSettingsRow> {
  await tx
    .insert(siteSettings)
    .values({ id: 1, activeCircuitYear: defaultYear })
    .onConflictDoNothing();
  const [row] = await tx.select().from(siteSettings).where(eq(siteSettings.id, 1)).for('update');
  if (!row) throw new Error('site_settings row is missing');
  return row;
}

export async function updateSettings(
  tx: DbTransaction,
  values: SiteSettingsValues,
): Promise<SiteSettingsRow> {
  const [row] = await tx.update(siteSettings).set(values).where(eq(siteSettings.id, 1)).returning();
  if (!row) throw new Error('site_settings update returned nothing');
  return row;
}

// ---- races ----------------------------------------------------------------------------------

export function listRacesOfYear(db: DbExecutor, year: number): Promise<SiteRaceRow[]> {
  return db
    .select()
    .from(siteRaces)
    .where(eq(siteRaces.circuitYear, year))
    .orderBy(asc(siteRaces.raceDate), asc(siteRaces.title), asc(siteRaces.id));
}

export async function listRaceYears(db: DbExecutor): Promise<number[]> {
  const rows = await db
    .selectDistinct({ year: siteRaces.circuitYear })
    .from(siteRaces)
    .orderBy(asc(siteRaces.circuitYear));
  return rows.map((row) => row.year);
}

export async function findRace(db: DbExecutor, id: string): Promise<SiteRaceRow | null> {
  const [row] = await db.select().from(siteRaces).where(eq(siteRaces.id, id)).limit(1);
  return row ?? null;
}

export async function insertRace(tx: DbTransaction, values: SiteRaceValues): Promise<SiteRaceRow> {
  const [row] = await tx.insert(siteRaces).values(values).returning();
  if (!row) throw new Error('site_races insert returned nothing');
  return row;
}

export async function updateRace(
  tx: DbTransaction,
  id: string,
  values: Partial<SiteRaceValues>,
): Promise<SiteRaceRow> {
  const [row] = await tx.update(siteRaces).set(values).where(eq(siteRaces.id, id)).returning();
  if (!row) throw new Error('site_races update returned nothing');
  return row;
}

export async function deleteRace(tx: DbTransaction, id: string): Promise<void> {
  await tx.delete(siteRaces).where(eq(siteRaces.id, id));
}

export async function countRacesOfYear(db: DbExecutor, year: number): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(siteRaces)
    .where(eq(siteRaces.circuitYear, year));
  return row?.total ?? 0;
}

// ---- partners -------------------------------------------------------------------------------

export async function lockPartners(tx: DbTransaction): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${PARTNERS_LOCK})`);
}

/** The kinds in the order the site shows them (the enum order), then by position. */
export function listPartners(db: DbExecutor): Promise<SitePartnerRow[]> {
  return db
    .select()
    .from(sitePartners)
    .orderBy(asc(sitePartners.kind), asc(sitePartners.position), asc(sitePartners.id));
}

export function listPartnersOfKind(
  db: DbExecutor,
  kind: SitePartnerKindValue,
): Promise<SitePartnerRow[]> {
  return db
    .select()
    .from(sitePartners)
    .where(eq(sitePartners.kind, kind))
    .orderBy(asc(sitePartners.position));
}

export async function findPartner(db: DbExecutor, id: string): Promise<SitePartnerRow | null> {
  const [row] = await db.select().from(sitePartners).where(eq(sitePartners.id, id)).limit(1);
  return row ?? null;
}

export async function nextPartnerPosition(
  tx: DbTransaction,
  kind: SitePartnerKindValue,
): Promise<number> {
  const [row] = await tx
    .select({ next: sql<number>`coalesce(max(${sitePartners.position}) + 1, 0)::int` })
    .from(sitePartners)
    .where(eq(sitePartners.kind, kind));
  return row?.next ?? 0;
}

export async function insertPartner(
  tx: DbTransaction,
  values: typeof sitePartners.$inferInsert,
): Promise<SitePartnerRow> {
  const [row] = await tx.insert(sitePartners).values(values).returning();
  if (!row) throw new Error('site_partners insert returned nothing');
  return row;
}

export async function updatePartner(
  tx: DbTransaction,
  id: string,
  values: Partial<typeof sitePartners.$inferInsert>,
): Promise<SitePartnerRow> {
  const [row] = await tx
    .update(sitePartners)
    .set(values)
    .where(eq(sitePartners.id, id))
    .returning();
  if (!row) throw new Error('site_partners update returned nothing');
  return row;
}

export async function deletePartner(tx: DbTransaction, id: string): Promise<void> {
  await tx.delete(sitePartners).where(eq(sitePartners.id, id));
}

/**
 * Closes the gap a deleted partner leaves. The unique (kind, position) index is deferred, so the
 * whole shift is checked once, at commit.
 */
export async function closePartnerGap(
  tx: DbTransaction,
  kind: SitePartnerKindValue,
  afterPosition: number,
): Promise<void> {
  await tx
    .update(sitePartners)
    .set({ position: sql`${sitePartners.position} - 1` })
    .where(and(eq(sitePartners.kind, kind), gt(sitePartners.position, afterPosition)));
}

export async function setPartnerPosition(
  tx: DbTransaction,
  id: string,
  position: number,
): Promise<void> {
  await tx.update(sitePartners).set({ position }).where(eq(sitePartners.id, id));
}

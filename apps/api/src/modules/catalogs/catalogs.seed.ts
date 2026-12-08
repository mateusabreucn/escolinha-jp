import { asc, count, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import {
  categories,
  categoryDisciplines,
  disciplines,
  documentTypes,
  modalities,
  technicalLevels,
} from '../../db/schema/index.js';
import type { DbTransaction } from '../auth/auth.repository.js';
import { DISCIPLINES, MODALITIES, PROGRAMME } from './catalogs.catalogue.js';
import { lockCatalog } from './catalogs.repository.js';

// CBAt categories (M4 spec 4.4): the age in the year is the reference year minus the birth year.
const DEFAULT_CATEGORIES = [
  { code: 'initiation', name: 'Iniciação', ageMin: null, ageMax: 11 },
  { code: 'u14', name: 'Sub-14', ageMin: 12, ageMax: 13 },
  { code: 'u16', name: 'Sub-16', ageMin: 14, ageMax: 15 },
  { code: 'u18', name: 'Sub-18', ageMin: 16, ageMax: 17 },
  { code: 'u20', name: 'Sub-20', ageMin: 18, ageMax: 19 },
  { code: 'u23', name: 'Sub-23', ageMin: 20, ageMax: 22 },
  { code: 'adult', name: 'Adulto', ageMin: 23, ageMax: null },
] as const;

const DEFAULT_LEVELS = ['Iniciante', 'Intermediário', 'Avançado', 'Alto Rendimento'] as const;

/**
 * Placeholders: the foundation has not confirmed this list yet (M4-D17, "a confirmar com a
 * fundação"). `document_types` has no notes column and the names reach families in the public
 * form, so the note lives here only; management edits the rows in "Configurações".
 * `code` is the stable key: an edited name or rule never makes the seed insert a second copy. */
const DEFAULT_DOCUMENT_TYPES = [
  {
    code: 'athlete_identity',
    name: `Documento de identidade do atleta`,
    requirement: 'enrollment',
    minorsOnly: false,
    validityMonths: null,
  },
  {
    code: 'proof_of_residence',
    name: `Comprovante de residência`,
    requirement: 'enrollment',
    minorsOnly: false,
    validityMonths: null,
  },
  {
    code: 'guardian_identity',
    name: `Documento do responsável`,
    requirement: 'enrollment',
    minorsOnly: true,
    validityMonths: null,
  },
  {
    code: 'medical_certificate',
    name: `Atestado médico`,
    requirement: 'competition',
    minorsOnly: false,
    validityMonths: 12,
  },
  // N01 Art. 6º (M7-D30).
  {
    code: 'cpf_copy',
    name: `CPF do atleta`,
    requirement: 'competition',
    minorsOnly: false,
    validityMonths: null,
  },
  {
    code: 'sus_card',
    name: `Cartão SUS`,
    requirement: 'competition',
    minorsOnly: false,
    validityMonths: null,
  },
  {
    code: 'cbat_lgpd_term',
    name: `Termo LGPD da CBAt`,
    requirement: 'competition',
    minorsOnly: false,
    validityMonths: null,
  },
] as const;

async function isEmpty(
  tx: DbTransaction,
  table: typeof categories | typeof technicalLevels,
): Promise<boolean> {
  const [row] = await tx.select({ n: count() }).from(table as typeof categories);
  return (row?.n ?? 0) === 0;
}

/** Names match whatever the case and the spacing: "100M" is "100 m". */
const sameName = (a: string, b: string) => {
  const plain = (name: string) =>
    name.normalize('NFC').toLocaleLowerCase('pt-BR').replace(/\s/g, '');
  return plain(a) === plain(b);
};

/**
 * The row without a code that already carries a catalogue name: a base row seeded before the codes
 * were written, or one management created. The first of `rows`, which come active first.
 */
const uncoded = <T extends { code: string | null; name: string }>(rows: T[], name: string) =>
  rows.find((row) => row.code === null && sameName(row.name, name));

async function seedCategories(tx: DbTransaction): Promise<void> {
  if (await isEmpty(tx, categories)) {
    await tx
      .insert(categories)
      .values(DEFAULT_CATEGORIES.map((category, index) => ({ ...category, position: index + 1 })));
    return;
  }
  // Categories are never added to a table in use (their ages would overlap): only coded.
  const rows = await tx
    .select()
    .from(categories)
    .orderBy(desc(categories.active), asc(categories.position), asc(categories.id));
  for (const { code, name } of DEFAULT_CATEGORIES) {
    if (rows.some((row) => row.code === code)) continue;
    const found = uncoded(rows, name);
    if (found) await tx.update(categories).set({ code }).where(eq(categories.id, found.id));
  }
}

async function seedModalities(tx: DbTransaction): Promise<void> {
  const rows = await tx
    .select()
    .from(modalities)
    .orderBy(desc(modalities.active), asc(modalities.id));
  for (const { code, name, parent } of MODALITIES) {
    if (rows.some((row) => row.code === code)) continue;
    // Two rows with the name: the one at the catalogue's level of the tree.
    const level = (row: { parentId: string | null }) =>
      (row.parentId === null) === (parent === null) ? 0 : 1;
    const found = uncoded(
      [...rows].sort((a, b) => Number(b.active) - Number(a.active) || level(a) - level(b)),
      name,
    );
    if (found) {
      await tx.update(modalities).set({ code }).where(eq(modalities.id, found.id));
      found.code = code;
      continue;
    }
    const above = rows.find((row) => row.code === parent);
    const [inserted] = await tx
      .insert(modalities)
      // Two levels at most: under a parent that was moved, the new row goes beside it.
      .values({ code, name, parentId: above ? (above.parentId ?? above.id) : null })
      .returning();
    if (!inserted) throw new Error('modality insert returned nothing');
    rows.push(inserted);
  }
}

async function seedDisciplines(tx: DbTransaction): Promise<void> {
  const parents = await tx.select().from(modalities);
  const rows = await tx
    .select()
    .from(disciplines)
    .orderBy(desc(disciplines.active), asc(disciplines.id));
  const missing = [];
  for (const { modality, ...entry } of DISCIPLINES) {
    if (rows.some((row) => row.code === entry.code)) continue;
    const own = uncoded(rows, entry.name);
    if (own) {
      // Measured the same way it is the same event: it gets what the old form could not set.
      // Measured otherwise it stays theirs, and no second row with the name is added.
      if (own.measurement === entry.measurement && own.better === entry.better) {
        const { code, kind, distanceM, windMeasured, official } = entry;
        await tx
          .update(disciplines)
          .set({ code, kind, distanceM, windMeasured, official })
          .where(eq(disciplines.id, own.id));
        own.code = code;
      }
      continue;
    }
    const parent = parents.find((row) => row.code === modality);
    if (!parent) throw new Error(`catalogue modality ${modality} is missing`);
    missing.push({ ...entry, modalityId: parent.id });
  }
  if (missing.length > 0) await tx.insert(disciplines).values(missing);
}

/** Only the pairs whose category and discipline carry their code; nobody edits these rows. */
async function seedProgramme(tx: DbTransaction): Promise<void> {
  const categoryIds = new Map(
    (await tx.select().from(categories)).map((row) => [row.code, row.id]),
  );
  const disciplineIds = new Map(
    (await tx.select().from(disciplines)).map((row) => [row.code, row.id]),
  );
  const values = Object.entries(PROGRAMME).flatMap(([category, bySex]) =>
    (['male', 'female'] as const).flatMap((sex) =>
      bySex[sex].flatMap((discipline) => {
        const categoryId = categoryIds.get(category);
        const disciplineId = disciplineIds.get(discipline);
        return categoryId && disciplineId ? [{ categoryId, sex, disciplineId }] : [];
      }),
    ),
  );
  if (values.length > 0) await tx.insert(categoryDisciplines).values(values).onConflictDoNothing();
}

async function seedDocumentTypes(tx: DbTransaction): Promise<void> {
  const rows = await tx
    .select()
    .from(documentTypes)
    .orderBy(desc(documentTypes.active), asc(documentTypes.id));
  for (const type of DEFAULT_DOCUMENT_TYPES) {
    if (rows.some((row) => row.code === type.code)) continue;
    const own = uncoded(rows, type.name);
    if (own) {
      await tx.update(documentTypes).set({ code: type.code }).where(eq(documentTypes.id, own.id));
      own.code = type.code;
    } else {
      await tx.insert(documentTypes).values({ ...type });
    }
  }
}

/**
 * Inserts the default catalogs (M4 spec 4.4) and the CBAt catalogue (M7-D15). Idempotent by `code`
 * and safe on every deploy: it never renames, moves, reactivates or re-rules a row. The only write
 * on an existing row is on one that has a catalogue name and no code yet: it gets the code (a
 * discipline also gets its kind, distance, wind and official fields). Categories and technical levels are only inserted into an empty table. Runs under an advisory lock, so two
 * deploys at once insert once, and under the catalog locks, so no screen writes in between.
 */
export async function seedCatalogDefaults(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('escolinha.catalogs.seed'))`);
    for (const entity of ['categories', 'modalities', 'disciplines', 'document_types']) {
      await lockCatalog(tx, entity);
    }

    await seedCategories(tx);
    if (await isEmpty(tx, technicalLevels)) {
      await tx
        .insert(technicalLevels)
        .values(DEFAULT_LEVELS.map((name, index) => ({ name, position: index + 1 })));
    }
    await seedModalities(tx);
    await seedDisciplines(tx);
    await seedProgramme(tx);
    await seedDocumentTypes(tx);
  });
}

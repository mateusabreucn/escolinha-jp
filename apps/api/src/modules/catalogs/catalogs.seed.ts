import { count, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { categories, documentTypes, modalities, technicalLevels } from '../../db/schema/index.js';
import type { DbTransaction } from '../auth/auth.repository.js';

// CBAt categories (M4 spec 4.4): the age in the year is the reference year minus the birth year.
const DEFAULT_CATEGORIES = [
  { name: 'Iniciação', ageMin: null, ageMax: 11 },
  { name: 'Sub-14', ageMin: 12, ageMax: 13 },
  { name: 'Sub-16', ageMin: 14, ageMax: 15 },
  { name: 'Sub-18', ageMin: 16, ageMax: 17 },
  { name: 'Sub-20', ageMin: 18, ageMax: 19 },
  { name: 'Sub-23', ageMin: 20, ageMax: 22 },
  { name: 'Adulto', ageMin: 23, ageMax: null },
] as const;

const DEFAULT_LEVELS = ['Iniciante', 'Intermediário', 'Avançado', 'Alto Rendimento'] as const;

const DEFAULT_MODALITIES = [
  { name: 'Corrida', children: ['Velocidade', 'Meio-fundo', 'Fundo', 'Barreiras'] },
  { name: 'Campo', children: ['Saltos', 'Arremessos'] },
] as const;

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
] as const;

async function isEmpty(
  tx: DbTransaction,
  table: typeof categories | typeof technicalLevels | typeof modalities,
): Promise<boolean> {
  const [row] = await tx.select({ n: count() }).from(table as typeof categories);
  return (row?.n ?? 0) === 0;
}

/**
 * Inserts the default catalogs (M4 spec 4.4). Idempotent and never overwrites: a catalog that
 * already has rows is left alone, so a renamed, edited or deactivated default is never put back;
 * document types are matched by `code` for the same reason. No disciplines or locations: the
 * screens add them. Runs under an advisory lock, so two deploys at once insert once.
 */
export async function seedCatalogDefaults(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('escolinha.catalogs.seed'))`);

    if (await isEmpty(tx, categories)) {
      await tx
        .insert(categories)
        .values(
          DEFAULT_CATEGORIES.map((category, index) => ({ ...category, position: index + 1 })),
        );
    }
    if (await isEmpty(tx, technicalLevels)) {
      await tx
        .insert(technicalLevels)
        .values(DEFAULT_LEVELS.map((name, index) => ({ name, position: index + 1 })));
    }
    if (await isEmpty(tx, modalities)) {
      for (const { name, children } of DEFAULT_MODALITIES) {
        const [parent] = await tx.insert(modalities).values({ name }).returning({
          id: modalities.id,
        });
        if (!parent) throw new Error('modality insert returned nothing');
        await tx
          .insert(modalities)
          .values(children.map((child) => ({ name: child, parentId: parent.id })));
      }
    }
    await tx
      .insert(documentTypes)
      .values(DEFAULT_DOCUMENT_TYPES.map((type) => ({ ...type })))
      .onConflictDoNothing({ target: documentTypes.code });
  });
}

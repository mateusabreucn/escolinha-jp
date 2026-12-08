import { asc, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  expectedAddedDocumentTypes,
  expectedDisciplines,
  expectedModalities,
  expectedProgramme,
} from '../../../test/helpers/cbat-catalogue.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  categories,
  categoryDisciplines,
  disciplines,
  documentTypes,
  modalities,
  technicalLevels,
} from '../../db/schema/index.js';
import { seedCatalogDefaults } from './catalogs.seed.js';

let database: TestDatabase;
let connection: DbConnection;
const db = () => connection.db;
const seed = () => seedCatalogDefaults(connection.db);

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
});

afterAll(async () => {
  await connection.close();
  await database.stop();
});

beforeEach(async () => {
  await db().delete(categoryDisciplines);
  await db().delete(disciplines);
  await db().delete(modalities);
  await db().delete(categories);
  await db().delete(technicalLevels);
  await db().delete(documentTypes);
});

/** Every catalogue row, ids included: what "nothing changed" compares. */
async function everything() {
  return {
    categories: await db().select().from(categories).orderBy(asc(categories.id)),
    modalities: await db().select().from(modalities).orderBy(asc(modalities.id)),
    disciplines: await db().select().from(disciplines).orderBy(asc(disciplines.id)),
    documentTypes: await db().select().from(documentTypes).orderBy(asc(documentTypes.id)),
    programme: await programme(),
  };
}

async function programme(): Promise<string[]> {
  const found = await db()
    .select({
      category: categories.code,
      sex: categoryDisciplines.sex,
      discipline: disciplines.code,
    })
    .from(categoryDisciplines)
    .innerJoin(categories, eq(categories.id, categoryDisciplines.categoryId))
    .innerJoin(disciplines, eq(disciplines.id, categoryDisciplines.disciplineId));
  return found.map((row) => `${row.category} ${row.sex} ${row.discipline}`).sort();
}

/** The codes of the seeded catalogues, to compare two databases. */
async function codes() {
  const of = (found: { code: string | null }[]) => found.map((row) => row.code).sort();
  return {
    categories: of(await db().select().from(categories)),
    modalities: of(await db().select().from(modalities)),
    disciplines: of(await db().select().from(disciplines)),
    documentTypes: of(await db().select().from(documentTypes)),
  };
}

async function modalityByCode(code: string) {
  const [row] = await db().select().from(modalities).where(eq(modalities.code, code));
  return row;
}

async function disciplineByCode(code: string) {
  const [row] = await db().select().from(disciplines).where(eq(disciplines.code, code));
  return row;
}

/** What the seed of M4 to M6 wrote: the base rows without any code (S1 came without a seed). */
async function insertUncodedBaseRows() {
  const names = ['Iniciação', 'Sub-14', 'Sub-16', 'Sub-18', 'Sub-20', 'Sub-23', 'Adulto'];
  const ages = [
    [null, 11],
    [12, 13],
    [14, 15],
    [16, 17],
    [18, 19],
    [20, 22],
    [23, null],
  ] as const;
  await db()
    .insert(categories)
    .values(
      names.map((name, index) => ({
        name,
        ageMin: ages[index]![0],
        ageMax: ages[index]![1],
        position: index + 1,
      })),
    );
  for (const [parent, children] of [
    ['Corrida', ['Velocidade', 'Meio-fundo', 'Fundo', 'Barreiras']],
    ['Campo', ['Saltos', 'Arremessos']],
  ] as const) {
    const [row] = await db().insert(modalities).values({ name: parent }).returning();
    await db()
      .insert(modalities)
      .values(children.map((name) => ({ name, parentId: row!.id })));
  }
}

describe('catalogue seed against the catalogue file', () => {
  beforeEach(seed);

  it('adds the 14 modalities under their parents', async () => {
    const found = await db().select().from(modalities);
    const byId = new Map(found.map((row) => [row.id, row.code]));
    const actual = found.map((row) => ({
      code: row.code,
      name: row.name,
      parent: row.parentId ? byId.get(row.parentId) : null,
    }));

    expect(expectedModalities()).toHaveLength(14);
    expect(actual).toHaveLength(14);
    expect(actual).toEqual(expect.arrayContaining(expectedModalities()));
  });

  it('adds the 81 disciplines, 74 official and 7 extra, exactly as the file lists them', async () => {
    const found = await db()
      .select({
        code: disciplines.code,
        name: disciplines.name,
        modality: modalities.code,
        kind: disciplines.kind,
        measurement: disciplines.measurement,
        better: disciplines.better,
        distanceM: disciplines.distanceM,
        windMeasured: disciplines.windMeasured,
        official: disciplines.official,
        active: disciplines.active,
      })
      .from(disciplines)
      .innerJoin(modalities, eq(modalities.id, disciplines.modalityId));

    const expected = expectedDisciplines();
    expect(expected).toHaveLength(81);
    expect(expected.filter((row) => row.official)).toHaveLength(74);
    const byCode = <T extends { code: string | null }>(list: T[]) =>
      [...list].sort((a, b) => a.code!.localeCompare(b.code!));
    expect(byCode(found)).toEqual(byCode(expected.map((row) => ({ ...row, active: true }))));
  });

  it('adds the programme of every category and sex, and none for Iniciação', async () => {
    const actual = await programme();

    expect(actual).toEqual(expectedProgramme());
    expect(actual.filter((row) => row.startsWith('initiation '))).toEqual([]);
  });

  it('gives Sub-16 female the programme of the file', async () => {
    const female = (await programme())
      .filter((row) => row.startsWith('u16 female '))
      .map((row) => row.split(' ')[2]);

    expect(female.sort()).toEqual(
      [
        'run_75',
        'run_250',
        'run_1000',
        'run_2000',
        'hurdles_80_762',
        'hurdles_300_762',
        'steeple_1500_762',
        'walk_3000',
        'relay_4x75',
        'long_jump',
        'triple_jump',
        'high_jump',
        'pole_vault',
        'shot_3000',
        'discus_0750',
        'javelin_500',
        'hammer_3000',
        'pentathlon_f',
      ].sort(),
    );
  });

  it('adds the three competition document types beside the four it already had', async () => {
    const found = await db().select().from(documentTypes);

    expect(found).toHaveLength(7);
    expect(found).toEqual(
      expect.arrayContaining(
        expectedAddedDocumentTypes().map((type) => expect.objectContaining(type) as unknown),
      ),
    );
    expect(expectedAddedDocumentTypes()).toHaveLength(3);
  });

  it('codes the base categories', async () => {
    const found = await db().select().from(categories).orderBy(asc(categories.position));

    expect(found.map((row) => row.code)).toEqual([
      'initiation',
      'u14',
      'u16',
      'u18',
      'u20',
      'u23',
      'adult',
    ]);
  });
});

describe('catalogue seed run again', () => {
  it('changes nothing, ids included', async () => {
    await seed();
    const before = await everything();
    expect(before.disciplines).toHaveLength(81);

    await seed();

    expect(await everything()).toEqual(before);
  });

  it('inserts once when two deploys run at the same time', async () => {
    await Promise.all([seed(), seed()]);

    const found = await everything();
    expect(found.categories).toHaveLength(7);
    expect(found.modalities).toHaveLength(14);
    expect(found.disciplines).toHaveLength(81);
    expect(found.documentTypes).toHaveLength(7);
  });

  it('leaves renamed and deactivated seeded rows as they are', async () => {
    await seed();
    await db()
      .update(disciplines)
      .set({ name: '100 metros rasos' })
      .where(eq(disciplines.code, 'run_100'));
    await db().update(disciplines).set({ active: false }).where(eq(disciplines.code, 'run_200'));
    await db()
      .update(modalities)
      .set({ name: 'Tiros', active: false })
      .where(eq(modalities.code, 'sprints'));
    await db()
      .update(documentTypes)
      .set({ name: 'SUS', requirement: 'optional', active: false })
      .where(eq(documentTypes.code, 'sus_card'));
    const before = await everything();

    await seed();

    expect(await everything()).toEqual(before);
  });

  it('puts back a missing programme row and a missing discipline, under the coded modality', async () => {
    await seed();
    await db().update(modalities).set({ name: 'Provas de rua' }).where(eq(modalities.code, 'road'));
    const marathon = (await disciplineByCode('road_marathon'))!;
    await db().delete(disciplines).where(eq(disciplines.id, marathon.id));
    await db().delete(categoryDisciplines);

    await seed();

    expect((await disciplineByCode('road_marathon'))?.modalityId).toBe(marathon.modalityId);
    expect(await programme()).toEqual(expectedProgramme());
    expect(await db().select().from(modalities)).toHaveLength(14);
  });

  it('keeps the tree two levels deep when a parent was moved under another modality', async () => {
    await seed();
    const combined = (await modalityByCode('combined'))!;
    const field = (await modalityByCode('field'))!;
    await db().delete(categoryDisciplines);
    await db().delete(disciplines);
    await db().delete(modalities).where(eq(modalities.parentId, field.id));
    await db().update(modalities).set({ parentId: combined.id }).where(eq(modalities.id, field.id));

    await seed();

    expect((await modalityByCode('launches'))?.parentId).toBe(combined.id);
  });
});

describe('catalogue seed on a database seeded before the codes were written', () => {
  it('ends with the same codes as a fresh database and no duplicate', async () => {
    await seed();
    const fresh = await codes();
    await db().delete(categoryDisciplines);
    await db().delete(disciplines);
    await db().delete(modalities);
    await db().delete(categories);
    await db().delete(technicalLevels);
    await db().delete(documentTypes);
    await insertUncodedBaseRows();
    const before = await db().select().from(modalities);

    await seed();

    expect(await codes()).toEqual(fresh);
    const found = await db().select().from(modalities);
    expect(found).toHaveLength(14);
    for (const row of before) {
      expect(found).toContainEqual({ ...row, code: expect.any(String) as unknown });
    }
    expect(await db().select().from(categories)).toHaveLength(7);
    expect(await programme()).toEqual(expectedProgramme());
  });

  it('codes a deactivated base row without reactivating it', async () => {
    await insertUncodedBaseRows();
    await db().update(modalities).set({ active: false }).where(eq(modalities.name, 'Saltos'));
    await db().update(categories).set({ active: false }).where(eq(categories.name, 'Sub-23'));

    await seed();

    expect(await db().select().from(modalities).where(eq(modalities.name, 'Saltos'))).toEqual([
      expect.objectContaining({ code: 'jumps', active: false }),
    ]);
    expect(await db().select().from(categories).where(eq(categories.name, 'Sub-23'))).toEqual([
      expect.objectContaining({ code: 'u23', active: false }),
    ]);
  });

  it('leaves a renamed base row alone and adds the missing modality beside it', async () => {
    await insertUncodedBaseRows();
    await db()
      .update(modalities)
      .set({ name: 'Provas longas' })
      .where(eq(modalities.name, 'Fundo'));
    await db().update(categories).set({ name: 'Mirim' }).where(eq(categories.name, 'Sub-14'));

    await seed();

    expect(
      await db().select().from(modalities).where(eq(modalities.name, 'Provas longas')),
    ).toEqual([expect.objectContaining({ code: null })]);
    expect((await modalityByCode('long_distance'))?.name).toBe('Fundo');
    // Categories are never added to a table that has rows: no code, so no programme for it.
    expect(await db().select().from(categories)).toHaveLength(7);
    expect(await db().select().from(categories).where(isNull(categories.code))).toEqual([
      expect.objectContaining({ name: 'Mirim' }),
    ]);
    expect((await programme()).filter((row) => row.startsWith('u14 '))).toEqual([]);
  });
});

describe('catalogue seed on a database where management already used a catalogue name', () => {
  async function aModality(name: string) {
    const [row] = await db().insert(modalities).values({ name }).returning();
    return row!;
  }

  it('takes their modality as the catalogue one instead of adding a second', async () => {
    const own = await aModality('marcha  Atlética');

    await seed();

    expect(await modalityByCode('race_walk')).toEqual({ ...own, code: 'race_walk' });
    expect(await db().select().from(modalities)).toHaveLength(14);
    expect((await disciplineByCode('walk_2000'))?.modalityId).toBe(own.id);
  });

  it('completes their discipline when it measures the same, keeping what they typed', async () => {
    const modality = await aModality('Minhas provas');
    const [own] = await db()
      .insert(disciplines)
      .values({
        modalityId: modality.id,
        name: '100M',
        measurement: 'time',
        better: 'lower',
        active: false,
      })
      .returning();

    await seed();

    expect(await disciplineByCode('run_100')).toEqual({
      ...own,
      code: 'run_100',
      distanceM: 100,
      windMeasured: true,
      official: true,
    });
    expect(await db().select().from(disciplines)).toHaveLength(81);
    expect(await programme()).toEqual(expectedProgramme());
  });

  it('leaves their discipline alone when it measures something else, and adds no second', async () => {
    const modality = await aModality('Minhas provas');
    const [own] = await db()
      .insert(disciplines)
      .values({
        modalityId: modality.id,
        name: 'Salto em altura',
        measurement: 'distance',
        better: 'higher',
      })
      .returning();

    await seed();
    await seed();

    expect(await db().select().from(disciplines).where(eq(disciplines.name, own!.name))).toEqual([
      own,
    ]);
    expect(await disciplineByCode('high_jump')).toBeUndefined();
    expect(await db().select().from(disciplines)).toHaveLength(81);
    expect((await programme()).filter((row) => row.endsWith(' high_jump'))).toEqual([]);
  });

  it('never takes over a row that already has a code, even with a catalogue name', async () => {
    const modality = await aModality('Minhas provas');
    const [own] = await db()
      .insert(disciplines)
      .values({
        modalityId: modality.id,
        name: '100 m',
        code: 'club_100',
        measurement: 'time',
        better: 'lower',
      })
      .returning();

    await seed();
    await seed();

    expect(await disciplineByCode('club_100')).toEqual(own);
    expect((await disciplineByCode('run_100'))?.id).not.toBe(own!.id);
    expect(await db().select().from(disciplines)).toHaveLength(82);
  });

  it('leaves alone a same-name discipline measured the same way in the other direction', async () => {
    const modality = await aModality('Minhas provas');
    const [own] = await db()
      .insert(disciplines)
      .values({
        modalityId: modality.id,
        name: '100 M',
        measurement: 'time',
        better: 'higher',
      })
      .returning();

    await seed();
    await seed();

    expect(await db().select().from(disciplines).where(eq(disciplines.id, own!.id))).toEqual([own]);
    expect(await disciplineByCode('run_100')).toBeUndefined();
    expect(await db().select().from(disciplines)).toHaveLength(81);
    expect((await programme()).filter((row) => row.endsWith(' run_100'))).toEqual([]);
  });

  it('gives their document type the code, keeping their rules', async () => {
    const [own] = await db()
      .insert(documentTypes)
      .values({ name: 'CPF do Atleta', requirement: 'optional', validityMonths: 6 })
      .returning();

    await seed();

    expect(
      await db().select().from(documentTypes).where(eq(documentTypes.code, 'cpf_copy')),
    ).toEqual([{ ...own, code: 'cpf_copy' }]);
    expect(await db().select().from(documentTypes)).toHaveLength(7);
  });
});

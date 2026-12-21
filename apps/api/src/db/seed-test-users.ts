import { fileURLToPath } from 'node:url';
import {
  localDay,
  PASSWORD_HISTORY_SIZE,
  passwordExpiresAt,
  type StoredRole,
} from '@escolinha/shared';
import { eq, inArray } from 'drizzle-orm';
import { loadConfig } from '../config/env.js';
import { recordAudit } from '../modules/audit/audit.service.js';
import { recordPasswordHash, setUserPassword } from '../modules/auth/auth.repository.js';
import type { DbTransaction } from '../modules/auth/auth.repository.js';
import { hashPassword } from '../modules/auth/password.js';
import {
  insertAthlete,
  insertGuardianLink,
  insertPerson,
  nextRegistrationNumber,
} from '../modules/enrollments/enrollments.repository.js';
import { insertPersonAndUser, insertUser } from '../modules/users/users.repository.js';
import { grantRoles } from '../modules/users/users.service.js';
import { createDb } from './client.js';
import { athleteGuardians, athletes, users } from './schema/index.js';

/**
 * Staging-only seed of ten test users, one per profile (DEV-349), so every role can be tried
 * without invites or real email. Run by hand on the VPS; never by `deploy.sh` or on API start-up.
 *
 * Every user gets the same weak password, which is acceptable only because the guard below makes
 * the script refuse to run anywhere but staging. The password is never printed or logged.
 */
export const TEST_USERS_PASSWORD = 'Teste@123';

type GuardianRelationship = (typeof athleteGuardians.$inferInsert)['relationship'];

export interface TestUserSpec {
  /** 1 to 10: the order of the table in the issue; the e-mail is `teste<number>@teste.com`. */
  number: number;
  fullName: string;
  email: string;
  roles: readonly StoredRole[];
  /** Synthetic but valid, for the athletes and the guardians (app rule); null for staff. */
  cpf: string | null;
  /** Fixed birth dates, so a test never drifts with the calendar. */
  athlete: { birthDate: string; sex: 'female' | 'male' } | null;
  /** The users (by number) this one is the guardian of. They come earlier in the list. */
  guardianOf: readonly number[];
  relationship: GuardianRelationship;
}

const spec = (
  number: number,
  fullName: string,
  roles: readonly StoredRole[],
  extra: Partial<Pick<TestUserSpec, 'cpf' | 'athlete' | 'guardianOf' | 'relationship'>> = {},
): TestUserSpec => ({
  number,
  fullName,
  email: `teste${number}@teste.com`,
  roles,
  cpf: extra.cpf ?? null,
  athlete: extra.athlete ?? null,
  guardianOf: extra.guardianOf ?? [],
  relationship: extra.relationship ?? 'other',
});

export const TEST_USER_SPECS: readonly TestUserSpec[] = [
  spec(1, 'Teste Administrador', ['admin']),
  spec(2, 'Teste Gestão', ['management']),
  spec(3, 'Teste Gestão e Treinador', ['management', 'coach']),
  spec(4, 'Teste Treinador', ['coach']),
  spec(5, 'Teste Atleta Menor 1', [], {
    cpf: '90000000507',
    athlete: { birthDate: '2014-03-10', sex: 'female' },
  }),
  spec(6, 'Teste Atleta Menor 2', [], {
    cpf: '90000000680',
    athlete: { birthDate: '2015-07-22', sex: 'male' },
  }),
  spec(7, 'Teste Atleta Menor 3', [], {
    cpf: '90000000760',
    athlete: { birthDate: '2016-11-05', sex: 'female' },
  }),
  spec(8, 'Teste Atleta Maior 1', [], {
    cpf: '90000000841',
    athlete: { birthDate: '1995-08-20', sex: 'male' },
  }),
  spec(9, 'Teste Atleta e Responsável do Menor 3', [], {
    cpf: '90000000922',
    athlete: { birthDate: '1990-05-15', sex: 'female' },
    guardianOf: [7],
    relationship: 'sibling',
  }),
  spec(10, 'Teste Responsável do Menor 1 e 2', [], {
    cpf: '90000001066',
    guardianOf: [5, 6],
    relationship: 'mother',
  }),
];

export class TestUsersSeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TestUsersSeedError';
  }
}

/** Only an explicit, exact `APP_ENV=staging` passes: production, development, unset, all refused. */
export function assertStagingOnly(appEnv: string | undefined): void {
  if (appEnv === 'staging') return;
  const shown = appEnv === undefined || appEnv.trim() === '' ? 'unset' : appEnv.slice(0, 40);
  throw new TestUsersSeedError(
    `Refusing to run db:seed:test-users: APP_ENV must be exactly "staging" (got ${shown}).`,
  );
}

export interface TestUsersSeedOptions {
  /** The raw `APP_ENV` of the process, checked before anything else happens. */
  appEnv: string | undefined;
  /** Clock override for deterministic tests; defaults to the current wall clock. */
  now?: () => Date;
  /** Line logger; defaults to stdout. Lines never carry the password, a hash or an e-mail. */
  log?: (line: string) => void;
}

export interface TestUsersSeedResult {
  created: number;
  /** Already there from an earlier run: left exactly as they were. */
  kept: number;
}

/** The athlete id of a user created (or kept) earlier in this run, by login email. */
async function athleteIdOfUser(tx: DbTransaction, email: string): Promise<string> {
  const [row] = await tx
    .select({ athleteId: athletes.id })
    .from(users)
    .innerJoin(athletes, eq(athletes.personId, users.personId))
    .where(eq(users.email, email));
  if (!row) {
    throw new TestUsersSeedError(
      `Cannot link a guardian: ${email} is not an athlete. Nothing was written.`,
    );
  }
  return row.athleteId;
}

/**
 * Idempotent, keyed by login email, all in one transaction (all ten or none). A user that already
 * exists is kept as it is, password and status included; other users are never read or touched.
 * No invite token and no email are created: each user is made `active` with the fixed password,
 * its expiry date and its history row, exactly as a password set through the API would leave it.
 */
export async function runTestUsersSeed(
  databaseUrl: string,
  options: TestUsersSeedOptions,
): Promise<TestUsersSeedResult> {
  assertStagingOnly(options.appEnv);

  const log =
    options.log ??
    ((line: string) => {
      process.stdout.write(`${line}\n`);
    });
  const now = options.now?.() ?? new Date();
  const today = localDay(now);
  log('seed:test-users: target APP_ENV=staging');

  const connection = createDb(databaseUrl);
  try {
    return await connection.db.transaction(async (tx) => {
      const existing = await tx
        .select({ email: users.email })
        .from(users)
        .where(
          inArray(
            users.email,
            TEST_USER_SPECS.map((candidate) => candidate.email),
          ),
        );
      const present = new Set(existing.map((row) => row.email));
      let created = 0;

      for (const user of TEST_USER_SPECS) {
        if (present.has(user.email)) continue;
        const { userId, personId } = await createUser(tx, user);
        await recordAudit(tx, {
          actor: null,
          action: 'user.invite',
          entity: 'user',
          entityId: userId,
          after: { email: user.email, fullName: user.fullName },
          ip: null,
        });
        for (const role of user.roles) {
          await recordAudit(tx, {
            actor: null,
            action: 'role.grant',
            entity: 'user',
            entityId: userId,
            after: { role },
            ip: null,
          });
        }
        await setFixedPassword(tx, userId, now);

        if (user.athlete !== null) {
          const athleteId = await insertAthlete(tx, {
            personId,
            registrationNumber: await nextRegistrationNumber(tx),
            status: 'active',
            enrolledAt: today,
          });
          await recordAudit(tx, {
            actor: null,
            action: 'athlete.create',
            entity: 'athlete',
            entityId: athleteId,
            after: { personId, status: 'active', enrolledAt: today },
            ip: null,
          });
        }
        for (const childNumber of user.guardianOf) {
          const childEmail = `teste${childNumber}@teste.com`;
          const athleteId = await athleteIdOfUser(tx, childEmail);
          await insertGuardianLink(tx, {
            athleteId,
            guardianPersonId: personId,
            relationship: user.relationship,
            isPrimary: true,
          });
          await recordAudit(tx, {
            actor: null,
            action: 'guardian.link',
            entity: 'athlete_guardian',
            entityId: athleteId,
            after: {
              guardianPersonId: personId,
              relationship: user.relationship,
              isPrimary: true,
            },
            ip: null,
          });
        }
        created += 1;
      }

      const result = { created, kept: TEST_USER_SPECS.length - created };
      log(`seed:test-users: done (created=${result.created}, kept=${result.kept})`);
      return result;
    });
  } finally {
    await connection.close();
  }
}

/** Person (with CPF, birth date and sex when the profile needs them), login and stored roles. */
async function createUser(
  tx: DbTransaction,
  user: TestUserSpec,
): Promise<{ userId: string; personId: string }> {
  let ids: { userId: string; personId: string };
  if (user.cpf === null) {
    ids = await insertPersonAndUser(tx, { fullName: user.fullName, email: user.email });
  } else {
    const personId = await insertPerson(tx, {
      fullName: user.fullName,
      cpf: user.cpf,
      rg: null,
      birthDate: user.athlete?.birthDate ?? null,
      sex: user.athlete?.sex ?? null,
      phone: null,
      contactEmail: null,
      addressZip: null,
      addressStreet: null,
      addressNumber: null,
      addressComplement: null,
      addressDistrict: null,
      addressCity: null,
      addressState: null,
    });
    ids = { userId: await insertUser(tx, { personId, email: user.email }), personId };
  }
  await grantRoles(tx, ids.userId, user.roles, null);
  return ids;
}

/** Active, with the password valid for a year and remembered in the history (DEV-338). */
async function setFixedPassword(tx: DbTransaction, userId: string, now: Date): Promise<void> {
  const passwordHash = await hashPassword(TEST_USERS_PASSWORD);
  await setUserPassword(tx, userId, {
    passwordHash,
    status: 'active',
    passwordExpiresAt: passwordExpiresAt(now),
  });
  await recordPasswordHash(tx, userId, passwordHash, PASSWORD_HISTORY_SIZE, now);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    assertStagingOnly(process.env.APP_ENV);
    const config = loadConfig(process.env);
    await runTestUsersSeed(config.databaseUrl, { appEnv: process.env.APP_ENV });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`seed:test-users: ${message}\n`);
    process.exitCode = 1;
  }
}

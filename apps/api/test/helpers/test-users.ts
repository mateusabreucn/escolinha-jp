import type { StoredRole } from '@escolinha/shared';
import { hashPassword } from '../../src/modules/auth/password.js';
import type { Db } from '../../src/db/client.js';
import { coaches, people, userRoles, users } from '../../src/db/schema/index.js';

export interface TestUserInput {
  email: string;
  fullName?: string;
  /** Omit for an invited user, who has no password yet. */
  password?: string;
  status?: 'invited' | 'active' | 'inactive';
  roles?: StoredRole[];
}

export interface TestUser {
  id: string;
  personId: string;
  email: string;
  fullName: string;
}

/**
 * Inserts a person and their user (and stored roles) straight into the database. A `coach` also
 * gets their `coaches` row, as every real grant path does (M5-D4).
 */
export async function createTestUser(db: Db, input: TestUserInput): Promise<TestUser> {
  const fullName = input.fullName ?? 'Pessoa de Teste';
  const [person] = await db.insert(people).values({ fullName }).returning({ id: people.id });
  if (!person) throw new Error('person insert returned nothing');
  const [user] = await db
    .insert(users)
    .values({
      personId: person.id,
      email: input.email,
      passwordHash: input.password === undefined ? null : await hashPassword(input.password),
      status: input.status ?? (input.password === undefined ? 'invited' : 'active'),
    })
    .returning({ id: users.id });
  if (!user) throw new Error('user insert returned nothing');
  if (input.roles?.length) {
    await db.insert(userRoles).values(input.roles.map((role) => ({ userId: user.id, role })));
  }
  if (input.roles?.includes('coach')) await db.insert(coaches).values({ userId: user.id });
  return { id: user.id, personId: person.id, email: input.email, fullName };
}

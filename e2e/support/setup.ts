import { randomInt } from 'node:crypto';
import {
  expect,
  request,
  type APIRequestContext,
  type BrowserContextOptions,
} from '@playwright/test';
import { adminStatePath, inviteToken, panel, randomCpf } from './accounts.js';

/**
 * The data a flow needs before its first screen, made through the API's own routes: no row is
 * written behind its back. What the flow under test does is done in the browser, not here.
 */

/**
 * Headers that give a spec its own client address. The API limits invite acceptances and public
 * submissions per address, and every spec of both projects reaches it from this machine. The e2e
 * API trusts the loopback proxy (`TRUSTED_PROXY_CIDR` in the Playwright config), as production
 * trusts Caddy.
 */
export function clientAddress(): Record<string, string> {
  const octet = () => randomInt(1, 255);
  return { 'x-forwarded-for': `10.${octet()}.${octet()}.${octet()}` };
}

type Address = ReturnType<typeof clientAddress>;

/** A saved session: the file global setup wrote, or the state a context gave back. */
export type Session = NonNullable<BrowserContextOptions['storageState']>;

function apiContext(address: Address, storageState?: Session): Promise<APIRequestContext> {
  return request.newContext({
    baseURL: panel,
    extraHTTPHeaders: { origin: panel, ...address },
    ...(storageState !== undefined && { storageState }),
  });
}

export const adminApi = (address: Address) => apiContext(address, adminStatePath);

/** The API as a user who is already signed in, for what a spec sets up or checks behind the screen. */
export const apiAs = (address: Address, session: Session) => apiContext(address, session);

/** The body of a response that must have this status; the failure shows what the API said. */
export async function expectJson<T>(
  /** From the API context or seen by the browser: both are read the same way. */
  response: { url(): string; status(): number; text(): Promise<string>; json(): Promise<unknown> },
  status: number,
): Promise<T> {
  expect(response.status(), `${response.url()}: ${await response.text()}`).toBe(status);
  return (await response.json()) as T;
}

/** Accepts the invite queued for this email. The returned context holds the new session. */
export async function acceptInvite(
  address: Address,
  email: string,
  password: string,
): Promise<APIRequestContext> {
  const token = await inviteToken(email);
  if (token === null) throw new Error(`No invite was queued for ${email}.`);
  const api = await apiContext(address);
  await expectJson(await api.post('/api/auth/invite/accept', { data: { token, password } }), 200);
  return api;
}

export async function invitedCoach(
  address: Address,
  coach: { fullName: string; email: string; password: string },
): Promise<APIRequestContext> {
  const admin = await adminApi(address);
  const data = { fullName: coach.fullName, email: coach.email, roles: ['coach'] };
  await expectJson(await admin.post('/api/users', { data }), 201);
  await admin.dispose();
  return acceptInvite(address, coach.email, coach.password);
}

function formattedCpf(): string {
  return randomCpf().replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
}

const guardianPhone = '(64) 97777-0000';

interface Enrolled {
  fullName: string;
  /** The athlete's own e-mail; only an athlete who will log in needs one. */
  email?: string;
  birthDate: string;
  guardian?: { fullName: string; email: string };
}

/**
 * Enrolls a person in public, as a visitor does, and approves it as the admin. Returns the athlete's
 * id. A guardian listed here is invited by the approval itself, as in the panel.
 */
async function approvedAthlete(address: Address, athlete: Enrolled): Promise<string> {
  const snapshot = {
    athlete: {
      fullName: athlete.fullName,
      cpf: formattedCpf(),
      rg: '1234567',
      birthDate: athlete.birthDate,
      sex: 'female',
      phone: '(64) 98888-1111',
      ...(athlete.email !== undefined && { email: athlete.email }),
    },
    address: {
      zip: '75901-000',
      street: 'Rua das Flores',
      number: '120',
      district: 'Centro',
      city: 'Rio Verde',
      state: 'GO',
    },
    school: {},
    health: {},
    emergencyContact: { name: 'Contato Ficticio', phone: '64977776666' },
    sizes: {},
    modalityIds: [],
    imageConsent: true,
    dataConsent: true,
    guardians:
      athlete.guardian === undefined
        ? []
        : [
            {
              fullName: athlete.guardian.fullName,
              cpf: formattedCpf(),
              relationship: 'mother',
              phone: guardianPhone,
              email: athlete.guardian.email,
            },
          ],
    socioeconomic: {},
  };

  const visitor = await apiContext(address);
  const submit = () =>
    visitor.post('/api/public/enrollments', { multipart: { snapshot: JSON.stringify(snapshot) } });
  // The API reads only a few public submissions at a time, across all addresses, and answers 429
  // while the other specs' are in flight.
  let sent = await submit();
  await expect
    .poll(async () => {
      if (sent.status() === 429) sent = await submit();
      return sent.status();
    })
    .not.toBe(429);
  const { protocol } = await expectJson<{ protocol: string }>(sent, 201);
  await visitor.dispose();

  const admin = await adminApi(address);
  const { enrollments } = await expectJson<{ enrollments: { id: string }[] }>(
    await admin.get('/api/enrollments', { params: { search: protocol } }),
    200,
  );
  expect(enrollments).toHaveLength(1);
  const { athleteId } = await expectJson<{ athleteId: string }>(
    await admin.post(`/api/enrollments/${enrollments[0]?.id}/approve`),
    200,
  );
  await admin.dispose();
  return athleteId;
}

/** An adult athlete with their own login: enrolled in public, approved and invited. */
export async function athleteWithLogin(
  address: Address,
  athlete: { fullName: string; email: string; password: string },
): Promise<{ athleteId: string; session: APIRequestContext }> {
  const athleteId = await approvedAthlete(address, { ...athlete, birthDate: '1998-03-10' });

  const admin = await adminApi(address);
  const invited = await admin.post(`/api/athletes/${athleteId}/invite`);
  expect(invited.ok(), await invited.text()).toBe(true);
  await admin.dispose();

  return { athleteId, session: await acceptInvite(address, athlete.email, athlete.password) };
}

/** An adult athlete who never logs in: someone a coach has on the roster. */
export const athleteWithoutLogin = (address: Address, fullName: string) =>
  approvedAthlete(address, { fullName, birthDate: '1998-03-10' });

/**
 * A minor and the mother who logs in for them: enrolled in public, approved (which invites the
 * guardian) and the invite accepted. The guardian's session is the one returned.
 */
export async function minorWithGuardian(
  address: Address,
  family: {
    athleteName: string;
    guardianName: string;
    guardianEmail: string;
    guardianPassword: string;
  },
): Promise<{ athleteId: string; session: APIRequestContext }> {
  // Ten years old, whatever today is.
  const birthDate = `${new Date().getFullYear() - 10}-06-15`;
  const athleteId = await approvedAthlete(address, {
    fullName: family.athleteName,
    birthDate,
    guardian: { fullName: family.guardianName, email: family.guardianEmail },
  });
  return {
    athleteId,
    session: await acceptInvite(address, family.guardianEmail, family.guardianPassword),
  };
}

/** Marks the Mural as seen for this signed-in user so pre-existing posts do not affect unread counts. */
export async function markPostsSeen(address: Address, session: Session): Promise<void> {
  const api = await apiAs(address, session);
  const response = await api.post('/api/posts/seen');
  expect(response.status(), `${response.url()}: ${await response.text()}`).toBe(204);
  await api.dispose();
}

import { randomInt } from 'node:crypto';
import { expect, request, type APIRequestContext } from '@playwright/test';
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

function apiContext(address: Address, storageState?: string): Promise<APIRequestContext> {
  return request.newContext({
    baseURL: panel,
    extraHTTPHeaders: { origin: panel, ...address },
    ...(storageState !== undefined && { storageState }),
  });
}

export const adminApi = (address: Address) => apiContext(address, adminStatePath);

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

/** An adult athlete with their own login: enrolled in public, approved and invited. */
export async function athleteWithLogin(
  address: Address,
  athlete: { fullName: string; email: string; password: string },
): Promise<{ athleteId: string; session: APIRequestContext }> {
  const snapshot = {
    athlete: {
      fullName: athlete.fullName,
      cpf: formattedCpf(),
      rg: '1234567',
      birthDate: '1998-03-10',
      sex: 'female',
      phone: '(64) 98888-1111',
      email: athlete.email,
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
    guardians: [],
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
  const invited = await admin.post(`/api/athletes/${athleteId}/invite`);
  expect(invited.ok(), await invited.text()).toBe(true);
  await admin.dispose();

  return { athleteId, session: await acceptInvite(address, athlete.email, athlete.password) };
}

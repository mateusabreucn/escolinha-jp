import type {
  AthleteCbat,
  AthleteHealth,
  AthleteHistoryEntry,
  AthleteSocioeconomic,
  Guardian,
  AthleteProfile,
  AthleteSummary,
  CatalogCategory,
  CatalogModality,
  CatalogTechnicalLevel,
  CoachAthleteCbat,
  CoachAthleteProfile,
  CoachAthleteSummary,
  CoachGuardian,
  CurrentUser,
} from '@escolinha/api-client';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw-server';

export const ATHLETE_ID = '7d1f0c52-3b8e-4f1a-9a64-0e5c2b7d9a10';

const none = { athleteIds: [], guardianOfAthleteIds: [] };

export const managementUser: CurrentUser = {
  id: 'user-management',
  personId: 'person-management',
  fullName: 'Mara Gestora',
  email: 'mara@example.com',
  roles: ['management'],
  derived: none,
};

export const guardianUser: CurrentUser = {
  id: 'user-guardian',
  personId: 'person-guardian',
  fullName: 'Joana Souza',
  email: 'joana@example.com',
  roles: [],
  derived: { athleteIds: [], guardianOfAthleteIds: [ATHLETE_ID] },
};

export const selfUser: CurrentUser = {
  id: 'user-self',
  personId: 'person-self',
  fullName: 'Maria Souza',
  email: 'maria@example.com',
  roles: [],
  derived: { athleteIds: [ATHLETE_ID], guardianOfAthleteIds: [] },
};

export const LEVEL = {
  beginner: '11111111-1111-4111-8111-111111111111',
  advanced: '22222222-2222-4222-8222-222222222222',
};
export const CATEGORY = {
  sub14: '33333333-3333-4333-8333-333333333333',
  sub16: '44444444-4444-4444-8444-444444444444',
};
export const MODALITY = {
  running: '55555555-5555-4555-8555-555555555555',
  m100: '66666666-6666-4666-8666-666666666666',
  jump: '77777777-7777-4777-8777-777777777777',
};

export const levels: CatalogTechnicalLevel[] = [
  { id: LEVEL.beginner, name: 'Iniciante', position: 1, active: true },
  { id: LEVEL.advanced, name: 'Avançado', position: 2, active: true },
];
export const categories: CatalogCategory[] = [
  { id: CATEGORY.sub14, name: 'Sub-14', ageMin: 12, ageMax: 13, position: 1, active: true },
  { id: CATEGORY.sub16, name: 'Sub-16', ageMin: 14, ageMax: 15, position: 2, active: true },
];
export const modalities: CatalogModality[] = [
  { id: MODALITY.running, name: 'Corridas', parentId: null, active: true },
  { id: MODALITY.m100, name: '100 m', parentId: MODALITY.running, active: true },
  { id: MODALITY.jump, name: 'Salto em distância', parentId: null, active: true },
];

export function mockCatalogs() {
  server.use(
    http.get('*/api/catalogs/technical-levels', () => HttpResponse.json(levels)),
    http.get('*/api/catalogs/categories', () => HttpResponse.json(categories)),
    http.get('*/api/catalogs/modalities', () => HttpResponse.json(modalities)),
  );
}

export function summary(overrides: Partial<AthleteSummary> = {}): AthleteSummary {
  return {
    id: ATHLETE_ID,
    registrationNumber: 1,
    fullName: 'Maria Souza',
    birthDate: '2012-05-10',
    category: { id: CATEGORY.sub14, name: 'Sub-14' },
    technicalLevel: { id: LEVEL.beginner, name: 'Iniciante' },
    status: 'active',
    ...overrides,
  };
}

/** A minor (born 2012) unless `birthDate` says otherwise. */
export function profile(overrides: Partial<AthleteProfile> = {}): AthleteProfile {
  return {
    view: 'full',
    id: ATHLETE_ID,
    registrationNumber: 1,
    status: 'active',
    enrolledAt: '2026-11-20',
    leftAt: null,
    fullName: 'Maria Souza',
    cpf: '52998224725',
    rg: '1234567',
    birthDate: '2012-05-10',
    sex: 'female',
    phone: '64999990000',
    contactEmail: 'maria@example.com',
    addressZip: '75901000',
    addressStreet: 'Rua das Flores',
    addressNumber: '123',
    addressComplement: null,
    addressDistrict: 'Centro',
    addressCity: 'Rio Verde',
    addressState: 'GO',
    schoolName: 'Escola Municipal',
    schoolGrade: '9º ano',
    shirtSize: 'M',
    shortsSize: 'M',
    shoeSize: 38,
    emergencyContactName: 'Joana Souza',
    emergencyContactPhone: '64988887777',
    imageConsent: false,
    category: { id: CATEGORY.sub14, name: 'Sub-14' },
    technicalLevel: { id: LEVEL.beginner, name: 'Iniciante' },
    modalities: [
      { id: MODALITY.m100, name: '100 m', parentId: MODALITY.running, startedAt: '2026-11-20' },
    ],
    ...overrides,
  };
}

export function historyEntry(overrides: Partial<AthleteHistoryEntry> = {}): AthleteHistoryEntry {
  return {
    id: 1,
    createdAt: '2026-11-25T14:30:00.000Z',
    action: 'athlete.level_change',
    entity: 'athlete',
    entityId: ATHLETE_ID,
    actor: { userId: 'user-management', fullName: 'Mara Gestora' },
    changes: [],
    ...overrides,
  };
}

export function mockProfile(value: AthleteProfile = profile()) {
  server.use(http.get('*/api/athletes/:id', () => HttpResponse.json(value)));
}

/** Records the JSON body of every request to `method` `path`; answers with `answer`. */
export function mockWrite(
  method: 'put' | 'patch' | 'post',
  path: string,
  answer: () => Response = () => HttpResponse.json(profile()),
) {
  const bodies: unknown[] = [];
  server.use(
    http[method](path, async ({ request }) => {
      const text = await request.text();
      bodies.push(text ? (JSON.parse(text) as unknown) : null);
      return answer();
    }),
  );
  return bodies;
}

/** Records the path of every request the page makes, to prove a route was never requested. */
export function trackRequests() {
  const urls: string[] = [];
  const listener = ({ request }: { request: Request }) => {
    urls.push(new URL(request.url).pathname);
  };
  server.events.on('request:start', listener);
  return {
    urls,
    stop: () => server.events.removeListener('request:start', listener),
  };
}

export function health(overrides: Partial<AthleteHealth> = {}): AthleteHealth {
  return {
    bloodType: 'O+',
    allergies: 'Amendoim',
    medicalNotes: null,
    emergencyContactName: 'Joana Souza',
    emergencyContactPhone: '64988887777',
    ...overrides,
  };
}

export function mockHealth(value: AthleteHealth = health()) {
  server.use(http.get('*/api/athletes/:id/health', () => HttpResponse.json(value)));
}

export function socioeconomic(overrides: Partial<AthleteSocioeconomic> = {}): AthleteSocioeconomic {
  return {
    familyIncomeRange: 'Até 2 salários mínimos',
    householdSize: 4,
    schoolType: 'Pública',
    socialProgram: true,
    ...overrides,
  };
}

export function mockSocioeconomic(value: AthleteSocioeconomic = socioeconomic()) {
  server.use(http.get('*/api/athletes/:id/socioeconomic', () => HttpResponse.json(value)));
}

export const GUARDIAN_PERSON = {
  mother: 'a1111111-1111-4111-8111-111111111111',
  father: 'b2222222-2222-4222-8222-222222222222',
};

export function guardian(overrides: Partial<Guardian> = {}): Guardian {
  return {
    personId: GUARDIAN_PERSON.mother,
    fullName: 'Joana Souza',
    relationship: 'mother',
    isPrimary: true,
    phone: '64988887777',
    contactEmail: 'joana@example.com',
    loginStatus: 'active',
    ...overrides,
  };
}

export function mockGuardians(guardians: Guardian[] = [guardian()]) {
  server.use(
    http.get('*/api/athletes/:id/guardians', () => HttpResponse.json({ view: 'full', guardians })),
  );
}

/** One row of a coach's list (`view: coach`, M5-D1). */
export function coachSummary(overrides: Partial<CoachAthleteSummary> = {}): CoachAthleteSummary {
  return {
    id: ATHLETE_ID,
    fullName: 'Maria Souza',
    hasPhoto: true,
    category: { id: CATEGORY.sub14, name: 'Sub-14' },
    technicalLevel: { id: LEVEL.beginner, name: 'Iniciante' },
    modalities: [
      { id: MODALITY.m100, name: '100 m' },
      { id: MODALITY.jump, name: 'Salto em distância' },
    ],
    status: 'active',
    ...overrides,
  };
}

/** The coach profile: exactly the fields of the contract, no CPF, RG, e-mail or address. */
export function coachProfile(overrides: Partial<CoachAthleteProfile> = {}): CoachAthleteProfile {
  return {
    view: 'coach',
    id: ATHLETE_ID,
    fullName: 'Maria Souza',
    hasPhoto: true,
    birthDate: '2012-05-10',
    sex: 'female',
    phone: '64999990000',
    status: 'active',
    category: { id: CATEGORY.sub14, name: 'Sub-14' },
    technicalLevel: { id: LEVEL.beginner, name: 'Iniciante' },
    modalities: [
      { id: MODALITY.m100, name: '100 m', parentId: MODALITY.running, startedAt: '2026-11-20' },
    ],
    ...overrides,
  };
}

export function mockCoachProfile(value: CoachAthleteProfile = coachProfile()) {
  server.use(http.get('*/api/athletes/:id', () => HttpResponse.json(value)));
}

export function coachGuardian(overrides: Partial<CoachGuardian> = {}): CoachGuardian {
  return {
    personId: GUARDIAN_PERSON.mother,
    fullName: 'Joana Souza',
    relationship: 'mother',
    phone: '64988887777',
    ...overrides,
  };
}

export function mockCoachGuardians(guardians: CoachGuardian[] = [coachGuardian()]) {
  server.use(
    http.get('*/api/athletes/:id/guardians', () => HttpResponse.json({ view: 'coach', guardians })),
  );
}

/** The CBAt data of the full view (with the SUS card number). */
export function cbat(overrides: Partial<AthleteCbat> = {}): AthleteCbat {
  return {
    view: 'full',
    cbatNumber: '123456',
    cbatInscriptionValidUntil: '2027-03-31',
    susCardNumber: '898001234567890',
    ...overrides,
  };
}

/** What a coach of the athlete reads: no SUS card number. */
export function coachCbat(overrides: Partial<CoachAthleteCbat> = {}): CoachAthleteCbat {
  return {
    view: 'coach',
    cbatNumber: '123456',
    cbatInscriptionValidUntil: '2027-03-31',
    ...overrides,
  };
}

export function mockCbat(value: AthleteCbat | CoachAthleteCbat = cbat()) {
  server.use(http.get('*/api/athletes/:id/cbat', () => HttpResponse.json(value)));
}

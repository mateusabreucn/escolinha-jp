import { describe, expect, it } from 'vitest';
import { planApproval, type ApprovalFacts, type StoredPerson } from './enrollments.approval.js';
import type { StoredEnrollmentForm } from './enrollments.schemas.js';

const TODAY = '2026-11-25';

function form(overrides: Partial<StoredEnrollmentForm> = {}): StoredEnrollmentForm {
  return {
    athlete: {
      fullName: 'Maria Souza',
      cpf: '11144477735',
      birthDate: '2014-12-31',
      sex: 'female',
      phone: '64988881111',
    },
    address: {
      zip: '75901000',
      street: 'Rua das Flores',
      number: '120',
      district: 'Centro',
      city: 'Rio Verde',
      state: 'GO',
    },
    school: {},
    health: {},
    emergencyContact: { name: 'Ana', phone: '64977776666' },
    sizes: {},
    modalityIds: [],
    imageConsent: false,
    dataConsent: true,
    guardians: [
      {
        fullName: 'Carla Souza',
        cpf: '52998224725',
        relationship: 'mother',
        phone: '64999990000',
        email: 'carla@example.org',
      },
    ],
    socioeconomic: {},
    ...overrides,
  };
}

function person(overrides: Partial<StoredPerson>): StoredPerson {
  return {
    id: 'p-1',
    fullName: 'Carla Souza',
    cpf: '52998224725',
    rg: null,
    birthDate: null,
    sex: null,
    phone: null,
    contactEmail: null,
    addressZip: null,
    addressStreet: null,
    addressNumber: null,
    addressComplement: null,
    addressDistrict: null,
    addressCity: null,
    addressState: null,
    isAthlete: false,
    ...overrides,
  };
}

const noFacts = (): ApprovalFacts => ({
  peopleByCpf: new Map(),
  loginEmailByPerson: new Map(),
  loginPersonByEmail: new Map(),
});

describe('planApproval', () => {
  it('plans new people, an invite for a guardian with an email and none for a minor without one', () => {
    const plan = planApproval(form(), noFacts(), TODAY);
    expect(plan.athlete).toMatchObject({ existing: null, minor: true });
    expect(plan.athlete.login).toEqual({ outcome: 'no_email', email: null });
    expect(plan.guardians[0]).toMatchObject({ isPrimary: true, existing: null });
    expect(plan.guardians[0]!.login).toEqual({
      outcome: 'will_invite',
      email: 'carla@example.org',
    });
    expect(plan.blockingProblems).toEqual([]);
  });

  it('judges minority on the approval day', () => {
    const adultToday = form({
      athlete: { ...form().athlete, birthDate: '2008-11-25' },
      guardians: [],
    });
    expect(planApproval(adultToday, noFacts(), TODAY).blockingProblems).toEqual([]);
    const minorToday = form({
      athlete: { ...form().athlete, birthDate: '2008-11-26' },
      guardians: [],
    });
    expect(planApproval(minorToday, noFacts(), TODAY).blockingProblems.map((p) => p.code)).toEqual([
      'minor_without_guardian',
    ]);
  });

  it('prefers has_login over the form email, so a matched person with a login is never re-invited', () => {
    const facts = noFacts();
    facts.peopleByCpf.set('52998224725', person({ id: 'p-1' }));
    facts.loginEmailByPerson.set('p-1', 'login@example.org');
    facts.loginPersonByEmail.set('login@example.org', 'p-1');
    const plan = planApproval(form(), facts, TODAY);
    expect(plan.guardians[0]!.login).toEqual({ outcome: 'has_login', email: 'login@example.org' });
  });

  it('marks an email used by another person’s login as a conflict', () => {
    const facts = noFacts();
    facts.loginPersonByEmail.set('carla@example.org', 'someone-else');
    const plan = planApproval(form(), facts, TODAY);
    expect(plan.guardians[0]!.login.outcome).toBe('email_conflict');
    expect(plan.blockingProblems).toEqual([
      expect.objectContaining({ code: 'email_conflict', subject: 'guardian', guardianIndex: 0 }),
    ]);
  });

  it('marks every person in the form who would be invited with the same email as a conflict', () => {
    const adult = { ...form().athlete, birthDate: '1990-01-01', email: 'carla@example.org' };
    const plan = planApproval(form({ athlete: adult }), noFacts(), TODAY);
    expect(plan.athlete.login.outcome).toBe('email_conflict');
    expect(plan.guardians[0]!.login.outcome).toBe('email_conflict');
    expect(plan.blockingProblems[0]!.message).toContain('repete');
  });

  it('plans no_email for a minor who gives a guardian’s email, and invites the guardian (M4-D27)', () => {
    const shared = form({ athlete: { ...form().athlete, email: 'carla@example.org' } });
    const plan = planApproval(shared, noFacts(), TODAY);
    expect(plan.athlete.login).toEqual({ outcome: 'no_email', email: null });
    expect(plan.guardians[0]!.login.outcome).toBe('will_invite');
    expect(plan.blockingProblems).toEqual([]);
  });

  it('blocks an athlete CPF that already has an athlete record', () => {
    const facts = noFacts();
    facts.peopleByCpf.set(
      '11144477735',
      person({ id: 'a-1', cpf: '11144477735', isAthlete: true }),
    );
    expect(planApproval(form(), facts, TODAY).blockingProblems.map((p) => p.code)).toEqual([
      'already_athlete',
    ]);
  });

  it('lists the fields where the form differs from the stored person, skipping blanks in the form', () => {
    const facts = noFacts();
    facts.peopleByCpf.set(
      '52998224725',
      person({ fullName: 'Carla Souza Lima', phone: '64999990000', contactEmail: null }),
    );
    const plan = planApproval(form(), facts, TODAY);
    expect(plan.guardians[0]!.differences).toEqual([
      { field: 'fullName', formValue: 'Carla Souza', storedValue: 'Carla Souza Lima' },
      { field: 'contactEmail', formValue: 'carla@example.org', storedValue: null },
    ]);
  });

  describe('a matched person without a login (M4-D22)', () => {
    const matched = (contactEmail: string | null) => {
      const facts = noFacts();
      facts.peopleByCpf.set('52998224725', person({ contactEmail }));
      return planApproval(form(), facts, TODAY).guardians[0]!.login;
    };

    it('is email_unverified, not blocking, when the stored email differs or is missing', () => {
      expect(matched('other@example.org')).toEqual({
        outcome: 'email_unverified',
        email: 'carla@example.org',
      });
      expect(matched(null).outcome).toBe('email_unverified');
      const facts = noFacts();
      facts.peopleByCpf.set('52998224725', person({ contactEmail: null }));
      expect(planApproval(form(), facts, TODAY).blockingProblems).toEqual([]);
    });

    it('is will_invite when the stored email matches once trimmed and lower-cased', () => {
      expect(matched('  Carla@Example.ORG ')).toEqual({
        outcome: 'will_invite',
        email: 'carla@example.org',
      });
    });

    it('is email_unverified, not a conflict, when the differing form email is another login', () => {
      const facts = noFacts();
      facts.peopleByCpf.set('52998224725', person({ contactEmail: null }));
      facts.loginPersonByEmail.set('carla@example.org', 'someone-else');
      const plan = planApproval(form(), facts, TODAY);
      expect(plan.guardians[0]!.login.outcome).toBe('email_unverified');
      expect(plan.blockingProblems).toEqual([]);
    });
  });
});

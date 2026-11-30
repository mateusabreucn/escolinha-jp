import { isMinorOn } from '@escolinha/shared';
import type {
  BlockingProblemCode,
  LoginOutcome,
  StoredEnrollmentForm,
} from './enrollments.schemas.js';

/**
 * The approval plan (M4-D8, D9, D10), with no I/O: what the preview shows and what the approval
 * writes come from this one function, so the two can never disagree.
 */

/** The stored person a CPF in the form matches, with the fields the preview compares. */
export interface StoredPerson {
  id: string;
  fullName: string;
  cpf: string | null;
  rg: string | null;
  birthDate: string | null;
  sex: string | null;
  phone: string | null;
  contactEmail: string | null;
  addressZip: string | null;
  addressStreet: string | null;
  addressNumber: string | null;
  addressComplement: string | null;
  addressDistrict: string | null;
  addressCity: string | null;
  addressState: string | null;
  /** The person already has an athlete record. */
  isAthlete: boolean;
}

/** What the database knows about the people and emails in the form, loaded before planning. */
export interface ApprovalFacts {
  peopleByCpf: Map<string, StoredPerson>;
  /** Login email of each matched person who has a login. */
  loginEmailByPerson: Map<string, string>;
  /** Owner (person id) of each form email that is already a login. */
  loginPersonByEmail: Map<string, string>;
}

/** A person row to insert when the CPF is new. Only what the form gives for that person. */
export type NewPersonValues = Omit<StoredPerson, 'id' | 'isAthlete'> & { cpf: string };

export interface Difference {
  field: string;
  formValue: string | null;
  storedValue: string | null;
}

export interface PersonPlan {
  fullName: string;
  cpf: string;
  /** The stored person with this CPF: linked as is, never overwritten (M4-D8). */
  existing: StoredPerson | null;
  /** Inserted only when `existing` is null. */
  newPerson: NewPersonValues;
  differences: Difference[];
  login: { outcome: LoginOutcome; email: string | null };
}

export interface GuardianPlan extends PersonPlan {
  relationship: StoredEnrollmentForm['guardians'][number]['relationship'];
  isPrimary: boolean;
}

export interface BlockingProblem {
  code: BlockingProblemCode;
  message: string;
  subject: 'athlete' | 'guardian';
  guardianIndex: number | null;
}

export interface ApprovalPlan {
  athlete: PersonPlan & { minor: boolean };
  guardians: GuardianPlan[];
  /** In the order the approve route reports them: the first one is its 409 code. */
  blockingProblems: BlockingProblem[];
}

const COMPARED_FIELDS = [
  'fullName',
  'rg',
  'birthDate',
  'sex',
  'phone',
  'contactEmail',
  'addressZip',
  'addressStreet',
  'addressNumber',
  'addressComplement',
  'addressDistrict',
  'addressCity',
  'addressState',
] as const satisfies readonly (keyof NewPersonValues)[];

/** A field the form leaves blank is not a difference: there is nothing to compare. */
function differencesOf(values: NewPersonValues, stored: StoredPerson | null): Difference[] {
  if (stored === null) return [];
  const differences: Difference[] = [];
  for (const field of COMPARED_FIELDS) {
    const formValue = values[field];
    if (formValue === null) continue;
    const storedValue = stored[field];
    if (formValue !== storedValue) differences.push({ field, formValue, storedValue });
  }
  return differences;
}

const EMPTY_PERSON = {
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
} satisfies Omit<NewPersonValues, 'fullName' | 'cpf'>;

function athleteValues(form: StoredEnrollmentForm): NewPersonValues {
  const { athlete, address } = form;
  return {
    ...EMPTY_PERSON,
    fullName: athlete.fullName,
    cpf: athlete.cpf,
    rg: athlete.rg ?? null,
    birthDate: athlete.birthDate,
    sex: athlete.sex,
    phone: athlete.phone,
    contactEmail: athlete.email ?? null,
    addressZip: address.zip,
    addressStreet: address.street,
    addressNumber: address.number,
    addressComplement: address.complement ?? null,
    addressDistrict: address.district,
    addressCity: address.city,
    addressState: address.state,
  };
}

/** A guardian's own contact data. The form's address is the athlete's, so it is not copied. */
function guardianValues(guardian: StoredEnrollmentForm['guardians'][number]): NewPersonValues {
  return {
    ...EMPTY_PERSON,
    fullName: guardian.fullName,
    cpf: guardian.cpf,
    phone: guardian.phone,
    contactEmail: guardian.email ?? null,
  };
}

/** Two people of the same form with one email: the form repeats it, no login exists yet (M4-D27). */
const REPEATED_EMAIL_MESSAGE =
  'O mesmo e-mail se repete na inscrição para duas pessoas. Corrija o e-mail na inscrição antes de aprovar.';

const MESSAGES: Record<BlockingProblemCode, string> = {
  already_athlete: 'Este CPF já pertence a um atleta cadastrado.',
  minor_without_guardian:
    'O atleta é menor de idade na data de hoje e precisa de pelo menos um responsável.',
  email_conflict:
    'Este e-mail já é usado no login de outra pessoa. Corrija o e-mail na inscrição antes de aprovar.',
};

/** A stored email as the form stores one (trimmed, lower-case), or null. */
function normalizedEmail(email: string | null): string | null {
  return email === null ? null : email.trim().toLowerCase();
}

/**
 * Plans the approval on `today` (`YYYY-MM-DD`, the local day). Login outcomes (M4-D9, amended by
 * M4-D22): a matched person who has a login keeps it (`has_login`); otherwise no email in the form
 * is `no_email`; a matched person whose stored contact email is missing or differs from the form's
 * is `email_unverified` (not invited, not blocking: a stranger's email never becomes an existing
 * person's login); an email that is already another person's login, or that two people in this
 * form would both be invited with, is `email_conflict`; anything else is `will_invite`.
 */
export function planApproval(
  form: StoredEnrollmentForm,
  facts: ApprovalFacts,
  today: string,
): ApprovalPlan {
  const guardianEmails = new Set(
    form.guardians.flatMap((guardian) => (guardian.email === undefined ? [] : [guardian.email])),
  );
  const person = (values: NewPersonValues, email: string | undefined): PersonPlan => {
    const existing = facts.peopleByCpf.get(values.cpf) ?? null;
    const login = existing ? facts.loginEmailByPerson.get(existing.id) : undefined;
    let outcome: LoginOutcome;
    if (login !== undefined) outcome = 'has_login';
    else if (email === undefined) outcome = 'no_email';
    else if (existing && normalizedEmail(existing.contactEmail) !== email) {
      outcome = 'email_unverified';
    } else if (facts.loginPersonByEmail.has(email)) outcome = 'email_conflict';
    else outcome = 'will_invite';
    return {
      fullName: values.fullName,
      cpf: values.cpf,
      existing,
      newPerson: values,
      differences: differencesOf(values, existing),
      login: { outcome, email: login ?? email ?? null },
    };
  };

  // M4-D27: a minor who gives a guardian's email is covered by that guardian's login.
  const minor = isMinorOn(form.athlete.birthDate, today);
  const athleteEmail =
    minor && form.athlete.email !== undefined && guardianEmails.has(form.athlete.email)
      ? undefined
      : form.athlete.email;
  const athlete = { ...person(athleteValues(form), athleteEmail), minor };
  const guardians: GuardianPlan[] = form.guardians.map((guardian, index) => ({
    ...person(guardianValues(guardian), guardian.email),
    relationship: guardian.relationship,
    isPrimary: index === 0,
  }));

  // Two people of this form would be invited with one email: the second insert would fail.
  const invited = [athlete, ...guardians].filter((plan) => plan.login.outcome === 'will_invite');
  const repeated = new Set<PersonPlan>();
  for (const plan of invited) {
    if (invited.some((other) => other !== plan && other.login.email === plan.login.email)) {
      plan.login = { ...plan.login, outcome: 'email_conflict' };
      repeated.add(plan);
    }
  }

  const blockingProblems: BlockingProblem[] = [];
  const problem = (
    code: BlockingProblemCode,
    subject: BlockingProblem['subject'],
    guardianIndex: number | null,
    message: string = MESSAGES[code],
  ) => blockingProblems.push({ code, message, subject, guardianIndex });
  const conflictMessage = (plan: PersonPlan) =>
    repeated.has(plan) ? REPEATED_EMAIL_MESSAGE : MESSAGES.email_conflict;

  if (athlete.existing?.isAthlete) problem('already_athlete', 'athlete', null);
  if (athlete.minor && guardians.length === 0) problem('minor_without_guardian', 'athlete', null);
  if (athlete.login.outcome === 'email_conflict') {
    problem('email_conflict', 'athlete', null, conflictMessage(athlete));
  }
  guardians.forEach((guardian, index) => {
    if (guardian.login.outcome === 'email_conflict') {
      problem('email_conflict', 'guardian', index, conflictMessage(guardian));
    }
  });

  return { athlete, guardians, blockingProblems };
}

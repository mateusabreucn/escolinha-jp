/** Enrollment form bodies for integration tests, valid on the fixed test clock (2026-11-25). */

/** The clock the enrollment tests run on: 2026-11-25 at noon in Rio Verde. */
export const ENROLLMENT_TEST_NOW = new Date('2026-11-25T15:00:00Z');

/** Values the tests look for in logs, audit rows and error bodies: they must never appear there. */
export const TRACKED_ALLERGY = 'Alergia-rastreada-dipirona';
export const TRACKED_NOTES = 'Nota-medica-rastreada-asma';
export const TRACKED_INCOME = 'Renda-rastreada-1-salario';

function checkDigit(digits: number[]): number {
  const length = digits.length;
  const sum = digits.reduce((total, digit, index) => total + digit * (length + 1 - index), 0);
  const remainder = (sum * 10) % 11;
  return remainder === 10 ? 0 : remainder;
}

let cpfCounter = 100_000_000;
/** A new valid CPF (digits only) on every call. */
export function nextCpf(): string {
  const base = [...String(cpfCounter++)].map(Number);
  const first = checkDigit(base);
  const second = checkDigit([...base, first]);
  return [...base, first, second].join('');
}

/** `11144477735` → `111.444.777-35`, as a family types it. */
export function punctuated(cpf: string): string {
  return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
}

export interface FormOptions {
  fullName?: string;
  /** Digits only. */
  cpf?: string;
  modalityIds?: string[];
}

/** A complete adult form, with health and socioeconomic values the tests track. */
export function adultForm(options: FormOptions = {}) {
  return {
    athlete: {
      fullName: options.fullName ?? 'João Pereira',
      cpf: punctuated(options.cpf ?? nextCpf()),
      rg: '1234567',
      birthDate: '1998-03-10',
      sex: 'male',
      phone: '(64) 98888-1111',
      email: 'joao@example.org',
    },
    address: {
      zip: '75901-000',
      street: 'Rua das Flores',
      number: '120',
      complement: 'Casa 2',
      district: 'Centro',
      city: 'Rio Verde',
      state: 'go',
    },
    school: { name: 'Escola Estadual', grade: '3º ano' },
    health: { bloodType: 'O+', allergies: TRACKED_ALLERGY, medicalNotes: TRACKED_NOTES },
    emergencyContact: { name: 'Ana Pereira', phone: '64977776666' },
    sizes: { shirt: 'M', shorts: 'M', shoe: 42 },
    modalityIds: options.modalityIds ?? [],
    imageConsent: true,
    dataConsent: true,
    guardians: [] as Record<string, unknown>[],
    socioeconomic: {
      familyIncomeRange: TRACKED_INCOME,
      householdSize: 4,
      schoolType: 'public',
      socialProgram: false,
    },
  };
}

/** A complete minor's form (12 in 2026) with one guardian. */
export function minorForm(options: FormOptions & { guardianCpf?: string } = {}) {
  const form = adultForm({ fullName: 'Maria Souza', ...options });
  form.athlete.birthDate = '2014-12-31';
  form.athlete.email = '';
  form.guardians = [
    {
      fullName: 'Carla Souza',
      cpf: punctuated(options.guardianCpf ?? nextCpf()),
      relationship: 'mother',
      phone: '(64) 99999-0000',
      email: 'carla@example.org',
    },
  ];
  return form;
}

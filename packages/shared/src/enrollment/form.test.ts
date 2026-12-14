import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEnrollmentFormSchema, enrollmentFormSchema } from './form.js';

const MODALITY_ID = '3f2b8c1e-5a47-4b7e-9d2a-1c6e8f0a4b11';
const schema = createEnrollmentFormSchema(() => new Date('2026-11-25T15:00:00Z'));

const guardian = {
  fullName: 'Maria da Silva',
  cpf: '529.982.247-25',
  relationship: 'mother',
  phone: '(64) 99999-0000',
  email: 'maria@example.org',
};

function adultForm() {
  return {
    athlete: {
      fullName: '  João Pereira  ',
      cpf: '111.444.777-35',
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
      state: 'GO',
    },
    school: { name: 'Escola Estadual', grade: '3º ano' },
    health: { bloodType: 'O+', allergies: 'Nenhuma', medicalNotes: '' },
    emergencyContact: { name: 'Ana Pereira', phone: '64977776666' },
    sizes: { shirt: 'M', shorts: 'M', shoe: 42 },
    modalityIds: [MODALITY_ID],
    agreementAccepted: true,
    guardians: [] as (typeof guardian)[],
    socioeconomic: {
      familyIncomeRange: 'Até 2 salários mínimos',
      householdSize: 4,
      schoolType: 'public',
      socialProgram: false,
    },
  };
}

function minorForm() {
  const form = adultForm();
  form.athlete.birthDate = '2014-12-31';
  form.athlete.cpf = '390.533.447-05';
  form.guardians = [guardian];
  return form;
}

describe('enrollmentFormSchema', () => {
  it('accepts a full valid adult without guardians and normalises the values', () => {
    const result = schema.safeParse(adultForm());
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.athlete.fullName).toBe('João Pereira');
    expect(result.data.athlete.cpf).toBe('11144477735');
    expect(result.data.athlete.phone).toBe('64988881111');
    expect(result.data.address.zip).toBe('75901000');
    expect(result.data.health.medicalNotes).toBeUndefined();
    expect(result.data.guardians).toEqual([]);
  });

  it('accepts a full valid minor with a guardian and keeps CPFs digits-only', () => {
    const result = schema.safeParse(minorForm());
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.guardians[0]?.cpf).toBe('52998224725');
    expect(result.data.guardians[0]?.phone).toBe('64999990000');
  });

  it('accepts the minimum a family must give', () => {
    const form = adultForm();
    const minimal = {
      athlete: {
        fullName: form.athlete.fullName,
        cpf: form.athlete.cpf,
        birthDate: form.athlete.birthDate,
        sex: form.athlete.sex,
        phone: form.athlete.phone,
      },
      address: { ...form.address, complement: undefined },
      health: {},
      emergencyContact: form.emergencyContact,
      agreementAccepted: true,
    };
    const result = schema.safeParse(minimal);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.guardians).toEqual([]);
    expect(result.data.modalityIds).toEqual([]);
    expect(result.data.socioeconomic).toEqual({});
  });

  it('refuses a minor without a guardian', () => {
    const form = minorForm();
    form.guardians = [];
    const result = schema.safeParse(form);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((issue) => issue.path[0] === 'guardians')).toBe(true);
  });

  it('judges minority on the submission date: the 18th birthday needs no guardian, the day before does', () => {
    const form = adultForm();
    form.athlete.birthDate = '2008-11-25';
    expect(schema.safeParse(form).success).toBe(true);
    form.athlete.birthDate = '2008-11-26';
    expect(schema.safeParse(form).success).toBe(false);
  });

  it('uses the São Paulo calendar day, not the UTC one', () => {
    // 2026-11-26T01:00Z is still 25 November (22:00) in Rio Verde.
    const lateEvening = createEnrollmentFormSchema(() => new Date('2026-11-26T01:00:00Z'));
    const form = adultForm();
    form.athlete.birthDate = '2008-11-26';
    expect(lateEvening.safeParse(form).success).toBe(false);
  });

  it('refuses an invalid CPF for the athlete and for a guardian', () => {
    const athlete = adultForm();
    athlete.athlete.cpf = '111.444.777-36';
    expect(schema.safeParse(athlete).success).toBe(false);

    const withGuardian = minorForm();
    withGuardian.guardians = [{ ...guardian, cpf: '529.982.247-24' }];
    expect(schema.safeParse(withGuardian).success).toBe(false);
  });

  it('refuses the athlete CPF repeated as a guardian CPF, with or without punctuation', () => {
    const form = minorForm();
    form.guardians = [{ ...guardian, cpf: '39053344705' }];
    const result = schema.safeParse(form);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((issue) => issue.path.join('.') === 'guardians.0.cpf')).toBe(
      true,
    );
  });

  it('refuses two guardians with the same CPF', () => {
    const form = minorForm();
    form.guardians = [guardian, { ...guardian, cpf: '52998224725', fullName: 'Outra Pessoa' }];
    expect(schema.safeParse(form).success).toBe(false);
  });

  it('refuses a missing or false agreement acceptance and drops legacy consent fields', () => {
    const missing: Record<string, unknown> = adultForm();
    delete missing.agreementAccepted;
    expect(schema.safeParse(missing).success).toBe(false);
    expect(schema.safeParse({ ...adultForm(), agreementAccepted: false }).success).toBe(false);
    expect(schema.safeParse({ ...missing, imageConsent: true, dataConsent: true }).success).toBe(
      false,
    );

    const parsed = schema.safeParse({
      ...adultForm(),
      imageConsent: false,
      dataConsent: true,
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.agreementAccepted).toBe(true);
    expect('imageConsent' in parsed.data).toBe(false);
    expect('dataConsent' in parsed.data).toBe(false);
  });

  it('refuses a null character in any text field', () => {
    const name = adultForm();
    name.athlete.fullName = 'Jo\u0000ão';
    expect(schema.safeParse(name).success).toBe(false);

    const notes = adultForm();
    notes.health.medicalNotes = 'ok\u0000';
    expect(schema.safeParse(notes).success).toBe(false);

    const guardianName = minorForm();
    guardianName.guardians = [{ ...guardian, fullName: 'Ma\u0000ria' }];
    expect(schema.safeParse(guardianName).success).toBe(false);
  });

  it('refuses four guardians and accepts three', () => {
    const three = minorForm();
    three.guardians = [
      guardian,
      { ...guardian, cpf: '111.444.777-35', fullName: 'Segundo' },
      { ...guardian, cpf: '123.456.789-09', fullName: 'Terceiro' },
    ];
    expect(schema.safeParse(three).success).toBe(true);

    const four = minorForm();
    four.guardians = [
      ...three.guardians,
      { ...guardian, cpf: '168.995.350-09', fullName: 'Quarto' },
    ];
    expect(schema.safeParse(four).success).toBe(false);
  });

  it('accepts only the 27 Brazilian states, in upper case', () => {
    for (const state of ['XX', 'go', 'BR']) {
      const form = adultForm();
      form.address.state = state;
      expect(schema.safeParse(form).success).toBe(false);
    }
    const form = adultForm();
    form.address.state = 'DF';
    expect(schema.parse(form).address.state).toBe('DF');
  });

  it('refuses an unknown relationship, sex and a future birth date', () => {
    const relationship = minorForm();
    relationship.guardians = [{ ...guardian, relationship: 'mãe' }];
    expect(schema.safeParse(relationship).success).toBe(false);

    const base = adultForm();
    expect(schema.safeParse({ ...base, athlete: { ...base.athlete, sex: 'x' } }).success).toBe(
      false,
    );
    expect(
      schema.safeParse({ ...base, athlete: { ...base.athlete, birthDate: '2026-11-26' } }).success,
    ).toBe(false);
  });

  it('refuses text over the length limit and a blank required name', () => {
    const long = adultForm();
    long.health.allergies = 'a'.repeat(2001);
    expect(schema.safeParse(long).success).toBe(false);

    const blank = adultForm();
    blank.athlete.fullName = '   ';
    expect(schema.safeParse(blank).success).toBe(false);
  });

  it('refuses repeated or malformed modality ids', () => {
    expect(
      schema.safeParse({ ...adultForm(), modalityIds: [MODALITY_ID, MODALITY_ID] }).success,
    ).toBe(false);
    expect(schema.safeParse({ ...adultForm(), modalityIds: ['abc'] }).success).toBe(false);
  });

  it('exports a default schema that reads the clock at parse time', () => {
    const adult = adultForm();
    expect(enrollmentFormSchema.safeParse(adult).success).toBe(true);
    const newborn = { ...adult, athlete: { ...adult.athlete, birthDate: '2000-01-01' } };
    expect(enrollmentFormSchema.safeParse(newborn).success).toBe(true);
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    expect(
      enrollmentFormSchema.safeParse({
        ...adult,
        athlete: { ...adult.athlete, birthDate: tomorrow },
      }).success,
    ).toBe(false);
  });

  it('refuses a huge CPF, phone or CEP input early, even when the digits inside are valid', () => {
    const padding = ' '.repeat(40);
    const cpfForm = adultForm();
    cpfForm.athlete.cpf = `${cpfForm.athlete.cpf}${padding}`;
    expect(schema.safeParse(cpfForm).success).toBe(false);

    const phoneForm = adultForm();
    phoneForm.athlete.phone = `${padding}${phoneForm.athlete.phone}`;
    expect(schema.safeParse(phoneForm).success).toBe(false);

    const zipForm = adultForm();
    zipForm.address.zip = `${zipForm.address.zip}${padding}`;
    expect(schema.safeParse(zipForm).success).toBe(false);
  });

  it('still accepts a punctuated CPF, phone and CEP within the limit', () => {
    expect(schema.safeParse(minorForm()).success).toBe(true);
  });

  describe('the exported schema and the clock', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('reads the clock at each parse, not when the module loaded', () => {
      const form = adultForm();
      form.athlete.birthDate = '2010-06-15';
      form.guardians = [];

      vi.useFakeTimers();
      vi.setSystemTime(new Date('2028-06-14T15:00:00Z')); // day before the 18th birthday
      expect(enrollmentFormSchema.safeParse(form).success).toBe(false);

      vi.setSystemTime(new Date('2028-06-15T15:00:00Z')); // the 18th birthday
      expect(enrollmentFormSchema.safeParse(form).success).toBe(true);

      vi.setSystemTime(new Date('2028-06-14T15:00:00Z'));
      expect(enrollmentFormSchema.safeParse(form).success).toBe(false);
    });
  });
});

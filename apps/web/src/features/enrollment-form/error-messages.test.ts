import { enrollmentFormSchema } from '@escolinha/shared';
import { describe, expect, it } from 'vitest';
import { messageFor, translateErrors } from './error-messages';

describe('messageFor', () => {
  it.each([
    ['athlete.fullName', 'too_small', 'Too small', 'Preencha este campo.'],
    ['athlete.cpf', 'custom', 'invalid CPF', 'CPF inválido. Confira os números.'],
    ['athlete.cpf', 'invalid_format', 'Invalid', 'CPF inválido. Confira os números.'],
    ['athlete.phone', 'custom', 'invalid phone', 'Telefone inválido. Use DDD e número.'],
    ['address.zip', 'custom', 'invalid CEP', 'CEP inválido. Use 8 números.'],
    ['athlete.birthDate', 'custom', 'cannot be in the future', 'A data não pode ser futura.'],
    ['athlete.birthDate', 'custom', 'invalid date', 'Data inválida.'],
    ['athlete.birthDate', 'invalid_format', 'expected YYYY-MM-DD', 'Informe a data.'],
    ['athlete.sex', 'invalid_value', 'Invalid option', 'Escolha uma opção.'],
    ['athlete.email', 'invalid_format', 'Invalid email', 'E-mail inválido.'],
    [
      'address.state',
      'invalid_format',
      'expected a two-letter state',
      'Use a sigla com duas letras, como GO.',
    ],
    [
      'guardians',
      'custom',
      'a minor needs at least one guardian',
      'Atleta menor de 18 anos precisa de pelo menos um responsável.',
    ],
    [
      'guardians.1.cpf',
      'custom',
      'CPF already used in this enrollment',
      'Este CPF já foi usado nesta inscrição.',
    ],
    [
      'dataConsent',
      'invalid_value',
      'Invalid input',
      'Para enviar a inscrição, aceite o uso dos dados.',
    ],
    ['sizes.shoe', 'invalid_type', 'Invalid input', 'Informe um número válido.'],
    ['health.allergies', 'too_big', 'Too big', 'Texto longo demais.'],
  ])('%s (%s: %s) reads %j', (path, type, message, expected) => {
    expect(messageFor(path, type, message)).toBe(expected);
  });

  it('never lets English text through for any issue of the shared schema', () => {
    const result = enrollmentFormSchema.safeParse({ athlete: { birthDate: '2999-01-01' } });
    expect(result.success).toBe(false);
    for (const issue of result.error?.issues ?? []) {
      expect(messageFor(issue.path.join('.'), issue.code, issue.message)).toMatch(/[.]$/);
    }
  });
});

describe('translateErrors', () => {
  it('rewrites the message of every nested error, keeping the shape', () => {
    const errors = {
      athlete: { cpf: { type: 'custom', message: 'invalid CPF' } },
      guardians: [{ phone: { type: 'custom', message: 'invalid phone' } }],
    };
    expect(translateErrors(errors)).toEqual({
      athlete: { cpf: { type: 'custom', message: 'CPF inválido. Confira os números.' } },
      guardians: [{ phone: { type: 'custom', message: 'Telefone inválido. Use DDD e número.' } }],
    });
  });

  it('asks to choose, not to fill in, when an empty select is the problem', () => {
    const errors = { address: { state: { type: 'invalid_format', message: 'Invalid' } } };
    expect(translateErrors(errors, { address: { state: '' } })).toEqual({
      address: { state: { type: 'invalid_format', message: 'Escolha uma opção.' } },
    });
  });

  it('reads an empty field as required, whatever format rule it also breaks', () => {
    const errors = {
      athlete: {
        cpf: { type: 'invalid_format', message: 'Invalid' },
        phone: { type: 'custom', message: 'invalid phone' },
        sex: { type: 'invalid_value', message: 'Invalid option' },
      },
    };
    const values = { athlete: { cpf: '', phone: '(64) 9', sex: undefined } };
    expect(translateErrors(errors, values)).toEqual({
      athlete: {
        cpf: { type: 'invalid_format', message: 'Preencha este campo.' },
        phone: { type: 'custom', message: 'Telefone inválido. Use DDD e número.' },
        sex: { type: 'invalid_value', message: 'Escolha uma opção.' },
      },
    });
  });
});

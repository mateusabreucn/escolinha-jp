/**
 * The shared schema validates for the API too, so its messages are English. Here each issue
 * becomes the pt-BR sentence the family reads next to the field.
 */

const BY_SCHEMA_MESSAGE: Record<string, string> = {
  'invalid CPF': 'CPF inválido. Confira os números.',
  'invalid phone': 'Telefone inválido. Use DDD e número.',
  'invalid CEP': 'CEP inválido. Use 8 números.',
  'cannot be in the future': 'A data não pode ser futura.',
  'invalid date': 'Data inválida.',
  'expected YYYY-MM-DD': 'Informe a data.',
  'too far in the past': 'Data inválida.',
  'a minor needs at least one guardian':
    'Atleta menor de 18 anos precisa de pelo menos um responsável.',
  'CPF already used in this enrollment': 'Este CPF já foi usado nesta inscrição.',
  'must not repeat a modality': 'Não repita a mesma modalidade.',
  'expected a two-letter state': 'Use a sigla com duas letras, como GO.',
  'must not contain a null character': 'Texto inválido.',
};

const BY_FIELD: Record<string, string> = {
  cpf: 'CPF inválido. Confira os números.',
  phone: 'Telefone inválido. Use DDD e número.',
  zip: 'CEP inválido. Use 8 números.',
  email: 'E-mail inválido.',
  state: 'Use a sigla com duas letras, como GO.',
  birthDate: 'Data inválida.',
};

/** Fields that are a select: empty means "choose", not "fill in". */
const SELECT_FIELDS = new Set(['state', 'sex', 'bloodType', 'relationship']);

const NUMERIC_FIELDS = new Set(['shoe', 'householdSize']);

const AGREEMENT_ACCEPTED = 'Para enviar a inscrição, aceite os termos.';

/** The pt-BR message for one issue of the shared schema. */
export function messageFor(path: string, type: string, message: string): string {
  const known = BY_SCHEMA_MESSAGE[message];
  if (known) return known;
  if (path === 'agreementAccepted') return AGREEMENT_ACCEPTED;
  const field = path.split('.').at(-1) ?? '';
  if (NUMERIC_FIELDS.has(field)) return 'Informe um número válido.';
  if (type === 'invalid_format') return BY_FIELD[field] ?? 'Formato inválido.';
  if (type === 'invalid_value') return 'Escolha uma opção.';
  if (type === 'too_big') return 'Texto longo demais.';
  if (type === 'too_small' || type === 'invalid_type') return 'Preencha este campo.';
  return BY_FIELD[field] ?? 'Valor inválido.';
}

function isFieldError(value: object): value is { type: string; message: string } {
  return (
    'type' in value &&
    'message' in value &&
    typeof value.type === 'string' &&
    typeof value.message === 'string'
  );
}

function valueAt(values: unknown, path: string): unknown {
  let current = values;
  for (const key of path.split('.')) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

function translate(value: unknown, path: string, values: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item, index) =>
      translate(item, path ? `${path}.${index}` : `${index}`, values),
    );
  }
  if (typeof value !== 'object' || value === null) return value;
  if (isFieldError(value)) {
    // A field left empty is "required", whatever format rule it also breaks.
    const empty =
      values !== undefined && isBlank(valueAt(values, path)) && value.type !== 'invalid_value';
    const required = SELECT_FIELDS.has(path.split('.').at(-1) ?? '')
      ? 'Escolha uma opção.'
      : 'Preencha este campo.';
    const message =
      empty && path !== 'agreementAccepted'
        ? required
        : messageFor(path, value.type, value.message);
    return { ...value, message };
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      translate(child, path ? `${path}.${key}` : key, values),
    ]),
  );
}

/**
 * Rewrites the message of every error in a React Hook Form errors tree, keeping its shape. With
 * the form `values`, an empty field reads "Preencha este campo." instead of a format complaint.
 */
export function translateErrors<T>(errors: T, values?: unknown): T {
  return translate(errors, '', values) as T;
}

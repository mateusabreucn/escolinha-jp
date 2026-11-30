import { z } from 'zod';

/** The 27 Brazilian federative units (26 states and the Federal District), as stored. */
export const BRAZILIAN_STATES = [
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MT',
  'MS',
  'MG',
  'PA',
  'PB',
  'PR',
  'PE',
  'PI',
  'RJ',
  'RN',
  'RS',
  'RO',
  'RR',
  'SC',
  'SP',
  'SE',
  'TO',
] as const;

export type BrazilianState = (typeof BRAZILIAN_STATES)[number];

/**
 * A Brazilian UF, exactly as listed: upper case, no spaces. Validation only; the database column
 * stays text. The message is the one the panel already translates.
 */
export const brazilianStateSchema = z.enum(BRAZILIAN_STATES, {
  error: 'expected a two-letter state',
});

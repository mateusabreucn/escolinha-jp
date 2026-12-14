import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import { MATRIX_ACTORS, matrixRows, STAFF } from '../testing/matrix-actors.js';
import type { Actor } from '../types.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

describe('settings policy', () => {
  // M6-D23: "Frequência e avisos" is read and edited by management and admin only.
  it.each(matrixRows({ 'settings.readAttendance': STAFF, 'settings.updateAttendance': STAFF }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  // M7-D31: Configurações → Competições, management and admin only.
  it.each(matrixRows({ 'settings.readCompetitions': STAFF, 'settings.updateCompetitions': STAFF }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );

  // M9-D4/D11 (DEV-309): Configurações → Fundação, management and admin only.
  it.each(matrixRows({ 'settings.readFoundation': STAFF, 'settings.updateFoundation': STAFF }))(
    '$role → $action: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action)).toBe(allowed);
    },
  );
});

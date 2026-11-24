import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS, auditActionLabel, auditEntityLabel } from './labels.js';

describe('audit labels', () => {
  it('has a pt-BR label for every audited action of M3', () => {
    expect(AUDIT_ACTIONS).toEqual([
      'user.invite',
      'user.update',
      'user.deactivate',
      'user.reactivate',
      'role.grant',
      'role.revoke',
      'person.update',
    ]);
    expect(auditActionLabel('user.invite')).toBe('Convite enviado');
    expect(auditActionLabel('role.revoke')).toBe('Papel removido');
  });

  it('falls back to the raw code for an action it does not know', () => {
    expect(auditActionLabel('athlete.update')).toBe('athlete.update');
  });

  it('labels entities and falls back to the raw name', () => {
    expect(auditEntityLabel('user')).toBe('Usuário');
    expect(auditEntityLabel('person')).toBe('Pessoa');
    expect(auditEntityLabel('athlete')).toBe('athlete');
  });
});

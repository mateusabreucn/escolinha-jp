import { describe, expect, it } from 'vitest';
import { auditFieldLabel, auditValueLabel, hasAuditFieldLabel } from './field-labels.js';

describe('audit field and value labels', () => {
  it('names a plain field and falls back to the raw name for an unknown one', () => {
    expect(auditFieldLabel('blockCount')).toBe('Quantidade de blocos');
    expect(auditFieldLabel('somethingNew')).toBe('somethingNew');
    expect(hasAuditFieldLabel('somethingNew')).toBe(false);
  });

  it('names a field that means something else in one entity', () => {
    expect(auditFieldLabel('position')).toBe('Colocação');
    expect(auditFieldLabel('position', 'site_partner')).toBe('Ordem');
  });

  it('names an enrollment form path, counting guardians from 1', () => {
    expect(auditFieldLabel('athlete.fullName')).toBe('Atleta: nome');
    expect(auditFieldLabel('guardians.0.cpf')).toBe('Responsável 1: CPF');
    expect(auditFieldLabel('guardians.2.relationship')).toBe('Responsável 3: parentesco');
    expect(hasAuditFieldLabel('guardians.0.unknown')).toBe(false);
  });

  it('labels a coded value by field, or by entity when the field is shared', () => {
    expect(auditValueLabel('user', 'role', 'management')).toBe('Gestão');
    expect(auditValueLabel('group', 'role', 'lead')).toBe('Treinador(a) responsável');
    expect(auditValueLabel('athlete', 'status', 'on_leave')).toBe('Afastado');
    expect(auditValueLabel('enrollments', 'status', 'approved')).toBe('Aprovada');
    expect(auditValueLabel('athlete_document', 'status', 'approved')).toBe('Aprovado');
    expect(auditValueLabel('enrollments', 'guardians.0.relationship', 'mother')).toBe('Mãe');
  });

  it('does not guess a value it does not know', () => {
    expect(auditValueLabel('user', 'role', 'janitor')).toBeUndefined();
    expect(auditValueLabel('user', 'fullName', 'Maria')).toBeUndefined();
    expect(auditValueLabel('user', 'role', 3)).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS, auditActionLabel, auditEntityLabel } from './labels.js';

describe('audit labels', () => {
  it('has a pt-BR label for every audited action of M3', () => {
    expect(AUDIT_ACTIONS.slice(0, 7)).toEqual([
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

  /** The audited actions of M4 (spec M4-D18), copied here so a new action cannot be forgotten. */
  const M4_ACTIONS = [
    'enrollment.submit',
    'enrollment.update',
    'enrollment.start_review',
    'enrollment.approve',
    'enrollment.reject',
    'athlete.create',
    'athlete.update',
    'athlete.level_change',
    'athlete.modality_add',
    'athlete.modality_end',
    'athlete.status_change',
    'athlete.health_update',
    'athlete.socioeconomic_update',
    'athlete.photo_update',
    'person.create',
    'person.update',
    'guardian.link',
    'guardian.update',
    'guardian.unlink',
    'user.invite',
    'document.upload',
    'document.approve',
    'document.request_resubmission',
    'catalog.create',
    'catalog.update',
    'catalog.deactivate',
    'catalog.reactivate',
  ];

  it.each(M4_ACTIONS)('has a pt-BR label for the M4 action %s', (action) => {
    expect(AUDIT_ACTIONS).toContain(action);
    const label = auditActionLabel(action);
    expect(label).not.toBe(action);
    expect(label).not.toMatch(/[._]/);
  });

  it('labels the athlete level change as "Nível alterado"', () => {
    expect(auditActionLabel('athlete.level_change')).toBe('Nível alterado');
  });

  it('lists each action once', () => {
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
  });

  it('falls back to the raw code for an action it does not know', () => {
    expect(auditActionLabel('athlete.unknown_action')).toBe('athlete.unknown_action');
  });

  it('labels entities and falls back to the raw name', () => {
    expect(auditEntityLabel('user')).toBe('Usuário');
    expect(auditEntityLabel('person')).toBe('Pessoa');
    expect(auditEntityLabel('athlete')).toBe('athlete');
  });
});

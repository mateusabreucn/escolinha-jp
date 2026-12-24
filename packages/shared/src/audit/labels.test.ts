import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS, AUDIT_ENTITIES, auditActionLabel, auditEntityLabel } from './labels.js';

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

  /** The audited actions of M5 (spec M5-D18 and M5-D23), copied here so a new action cannot be forgotten. */
  const M5_ACTIONS = [
    'group.create',
    'group.update',
    'group.deactivate',
    'group.reactivate',
    'group.coach_add',
    'group.coach_remove',
    'group.member_add',
    'group.member_remove',
    'training.create',
    'training.update',
    'training.duplicate',
    'training.delete',
    'assignment.create',
    'assignment.update',
    'assignment.delete',
    'assignment.exclude',
    'assignment.restore',
    'feedback_comment.update',
    'feedback_comment.delete',
    'feedback.update',
  ];

  it('labels the edit of a training answer (DEV-317)', () => {
    expect(auditActionLabel('feedback.update')).toBe('Resposta de treino alterada');
    expect(AUDIT_ENTITIES).toContain('feedback');
    expect(auditEntityLabel('feedback')).toBe('Resposta de treino');
  });

  it('labels the comment edit and delete (DEV-172)', () => {
    expect(auditActionLabel('feedback_comment.update')).toBe('Comentário de treino editado');
    expect(auditActionLabel('feedback_comment.delete')).toBe('Comentário de treino excluído');
    expect(AUDIT_ENTITIES).toContain('feedback_comment');
    expect(auditEntityLabel('feedback_comment')).toBe('Comentário de treino');
  });

  it('labels the deletion of a chat message (DEV-351)', () => {
    expect(AUDIT_ACTIONS).toContain('chat_message.delete');
    expect(auditActionLabel('chat_message.delete')).toBe('Mensagem da conversa excluída');
    expect(AUDIT_ENTITIES).toContain('chat_message');
    expect(auditEntityLabel('chat_message')).toBe('Mensagem da conversa');
  });

  it.each([
    ['person.photo_update', 'Foto da conta atualizada'],
    ['person.photo_remove', 'Foto da conta removida'],
  ])('labels the own photo action %s as "%s" (DEV-356)', (action, label) => {
    expect(AUDIT_ACTIONS).toContain(action);
    expect(auditActionLabel(action)).toBe(label);
  });

  it.each(M5_ACTIONS)('has a pt-BR label for the M5 action %s', (action) => {
    expect(AUDIT_ACTIONS).toContain(action);
    const label = auditActionLabel(action);
    expect(label).not.toBe(action);
    expect(label).not.toMatch(/[._]/);
  });

  it('calls a group "grupo", never "turma"', () => {
    const groupActions = M5_ACTIONS.filter((action) => action.startsWith('group.'));
    expect(groupActions).toHaveLength(8);
    for (const action of groupActions) {
      expect(auditActionLabel(action)).toMatch(/[Gg]rupo/);
      expect(auditActionLabel(action)).not.toMatch(/[Tt]urma/);
    }
    expect(auditActionLabel('group.create')).toBe('Grupo criado');
    expect(auditActionLabel('group.member_add')).toBe('Atleta adicionado ao grupo');
  });

  it('calls an assignment "treino agendado", never "atribuição" (DEV-182)', () => {
    expect(auditActionLabel('assignment.update')).toBe('Treino agendado atualizado');
    expect(auditActionLabel('assignment.delete')).toBe('Treino agendado excluído');
    expect(auditActionLabel('assignment.exclude')).toBe('Atleta excluído do treino agendado');
    expect(auditActionLabel('assignment.restore')).toBe('Atleta restaurado no treino agendado');
    expect(auditEntityLabel('assignment')).toBe('Treino agendado');
    const labels = [
      ...AUDIT_ACTIONS.map(auditActionLabel),
      ...AUDIT_ENTITIES.map(auditEntityLabel),
    ];
    expect(labels.filter((label) => /atribui[cç]/i.test(label))).toEqual([]);
  });

  it('lists each action once', () => {
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
  });

  it('falls back to the raw code for an action it does not know', () => {
    expect(auditActionLabel('athlete.unknown_action')).toBe('athlete.unknown_action');
  });

  /** The audit entities M4 writes (the `entity:` values under apps/api/src/modules), copied here so a new one cannot be forgotten. */
  const M4_ENTITIES = [
    'user',
    'person',
    'athlete',
    'athlete_document',
    'athlete_guardian',
    'enrollments',
    'categories',
    'technical_levels',
    'modalities',
    'disciplines',
    'document_types',
    'locations',
  ];

  it.each(M4_ENTITIES)('has a pt-BR label for the M4 entity %s', (entity) => {
    expect(AUDIT_ENTITIES).toContain(entity);
    const label = auditEntityLabel(entity);
    expect(label).not.toBe(entity);
    expect(label).not.toMatch(/[._]/);
  });

  it('labels the athlete and enrollment entities with the glossary terms', () => {
    expect(auditEntityLabel('athlete')).toBe('Atleta');
    expect(auditEntityLabel('athlete_document')).toBe('Documento do atleta');
    expect(auditEntityLabel('athlete_guardian')).toBe('Responsável');
    expect(auditEntityLabel('enrollments')).toBe('Inscrição');
  });

  it('labels entities and falls back to the raw name', () => {
    expect(auditEntityLabel('user')).toBe('Usuário');
    expect(auditEntityLabel('person')).toBe('Pessoa');
    expect(auditEntityLabel('unknown_entity')).toBe('unknown_entity');
  });

  /** The audit entities M5 writes (the `entity` values under apps/api/src/modules/{groups,trainings}), copied here so a new one cannot be forgotten. */
  const M5_ENTITIES = ['group', 'training', 'assignment', 'feedback', 'feedback_comment'];

  it.each(M5_ENTITIES)('has a pt-BR label for the M5 entity %s', (entity) => {
    expect(AUDIT_ENTITIES).toContain(entity);
    const label = auditEntityLabel(entity);
    expect(label).not.toBe(entity);
    expect(label).not.toMatch(/[._]/);
  });

  it('labels the M5 entities with the glossary terms', () => {
    expect(auditEntityLabel('group')).toBe('Grupo');
    expect(auditEntityLabel('training')).toBe('Treino');
    expect(auditEntityLabel('assignment')).toBe('Treino agendado');
    expect(auditEntityLabel('feedback_comment')).toBe('Comentário de treino');
  });

  /** The audited actions of M6 (spec M6-D10, D12, D14, D23), copied here so a new action cannot be forgotten. */
  const M6_ACTIONS = [
    ['attendance.open', 'Chamada aberta'],
    ['attendance.update', 'Marcação de presença alterada'],
    ['attendance.athlete_add', 'Atleta incluído na chamada'],
    ['attendance.athlete_remove', 'Atleta removido da chamada'],
    ['attendance.month_reopen', 'Mês de frequência reaberto'],
    ['attendance.month_close', 'Mês de frequência fechado'],
    ['attendance_justification.submit', 'Justificativa de falta enviada'],
    ['attendance_justification.decide', 'Justificativa de falta avaliada'],
    ['attendance_justification.cancel', 'Justificativa de falta cancelada'],
    ['settings.update', 'Configurações atualizadas'],
  ] as const;

  it.each(M6_ACTIONS)('labels the M6 action %s as "%s"', (action, label) => {
    expect(AUDIT_ACTIONS).toContain(action);
    expect(auditActionLabel(action)).toBe(label);
  });

  it.each([
    ['attendance_session', 'Chamada'],
    ['attendance_justification', 'Justificativa de falta'],
    ['attendance_month', 'Mês de frequência'],
    ['foundation_settings', 'Configurações da fundação'],
  ])('labels the M6 entity %s as "%s"', (entity, label) => {
    expect(AUDIT_ENTITIES).toContain(entity);
    expect(auditEntityLabel(entity)).toBe(label);
  });

  /** The audited actions M7 adds (spec M7-D38), copied here so a new action cannot be forgotten. */
  const M7_ACTIONS = [
    ['event.create', 'Evento criado'],
    ['event.update', 'Evento atualizado'],
    ['event.cancel', 'Evento cancelado'],
    ['event.delete', 'Evento excluído'],
    ['event.convoke', 'Atletas convocados para o evento'],
    ['event.participation_remove', 'Atleta removido do evento'],
    ['event.rsvp_on_behalf', 'Presença no evento respondida pela equipe'],
    ['travel_authorization.upload', 'Autorização de viagem enviada'],
    ['travel_authorization.approve', 'Autorização de viagem aprovada'],
    ['travel_authorization.request_resubmission', 'Reenvio de autorização de viagem solicitado'],
    ['competition_result.create', 'Resultado de competição lançado'],
    ['competition_result.update', 'Resultado de competição atualizado'],
    ['competition_result.delete', 'Resultado de competição excluído'],
    ['personal_mark.create', 'Marca pessoal adicionada'],
    ['personal_mark.update', 'Marca pessoal atualizada'],
    ['personal_mark.delete', 'Marca pessoal excluída'],
    ['training_item.discipline_link', 'Prova do exercício alterada'],
    ['training_mark.review', 'Marca de treino revisada'],
    ['training_mark.review_remove', 'Revisão de marca de treino desfeita'],
    ['athlete.cbat_update', 'Dados da CBAt atualizados'],
    ['calendar_feed.create', 'Link da agenda criado'],
    ['calendar_feed.revoke', 'Link da agenda desativado'],
  ] as const;

  it.each(M7_ACTIONS)('labels the M7 action %s as "%s"', (action, label) => {
    expect(AUDIT_ACTIONS).toContain(action);
    expect(auditActionLabel(action)).toBe(label);
  });

  it.each([
    ['event', 'Evento'],
    ['event_participation', 'Participação em evento'],
    ['travel_authorization', 'Autorização de viagem'],
    ['competition_result', 'Resultado de competição'],
    ['personal_mark', 'Marca pessoal'],
    ['training_item', 'Exercício do treino'],
    ['training_mark_review', 'Revisão de marca de treino'],
    ['calendar_feed', 'Link da agenda'],
  ])('labels the M7 entity %s as "%s"', (entity, label) => {
    expect(AUDIT_ENTITIES).toContain(entity);
    expect(auditEntityLabel(entity)).toBe(label);
  });

  /** The audited actions M8 adds (spec M8-D15 and M8-D21), copied here so a new action cannot be forgotten. */
  const M8_ACTIONS = [
    ['post.create', 'Publicação criada'],
    ['post.update', 'Publicação atualizada'],
    ['post.delete', 'Publicação excluída'],
    ['post.pin', 'Publicação fixada'],
    ['post.unpin', 'Publicação desafixada'],
    ['post.publish_public', 'Publicação exibida no site'],
    ['post.unpublish_public', 'Publicação removida do site'],
    ['post.close_comments', 'Comentários da publicação fechados'],
    ['post.open_comments', 'Comentários da publicação abertos'],
    ['post.close_poll', 'Enquete encerrada'],
    ['post_comment.update', 'Comentário da publicação editado'],
    ['post_comment.delete', 'Comentário da publicação excluído'],
    ['inventory_item.create', 'Item de estoque criado'],
    ['inventory_item.update', 'Item de estoque atualizado'],
    ['inventory_item.deactivate', 'Item de estoque desativado'],
    ['inventory_item.reactivate', 'Item de estoque reativado'],
    ['inventory_item.delete', 'Item de estoque excluído'],
    ['inventory_variant.create', 'Variação de estoque criada'],
    ['inventory_variant.update', 'Variação de estoque atualizada'],
    ['inventory_variant.deactivate', 'Variação de estoque desativada'],
    ['inventory_variant.reactivate', 'Variação de estoque reativada'],
    ['inventory_variant.delete', 'Variação de estoque excluída'],
    ['loan.create', 'Empréstimo de uniforme registrado'],
    ['loan.return', 'Devolução de uniforme registrada'],
    ['loan.lost', 'Perda de uniforme registrada'],
  ] as const;

  it.each(M8_ACTIONS)('labels the M8 action %s as "%s"', (action, label) => {
    expect(AUDIT_ACTIONS).toContain(action);
    expect(auditActionLabel(action)).toBe(label);
  });

  it.each([
    ['post', 'Publicação'],
    ['post_comment', 'Comentário da publicação'],
    ['inventory_categories', 'Categoria de estoque'],
    ['inventory_item', 'Item de estoque'],
    ['inventory_variant', 'Variação de estoque'],
    ['uniform_loan', 'Empréstimo de uniforme'],
  ])('labels the M8 entity %s as "%s"', (entity, label) => {
    expect(AUDIT_ENTITIES).toContain(entity);
    expect(auditEntityLabel(entity)).toBe(label);
  });

  /** The audited actions M9 adds (spec M9-D13). */
  const M9_ACTIONS = [
    ['site.settings.update', 'Textos e fotos do site atualizados'],
    ['site.race.create', 'Corrida do site criada'],
    ['site.race.update', 'Corrida do site atualizada'],
    ['site.race.delete', 'Corrida do site excluída'],
    ['site.race.copy', 'Corridas do site copiadas para outro ano'],
    ['site.partner.create', 'Parceiro do site criado'],
    ['site.partner.update', 'Parceiro do site atualizado'],
    ['site.partner.delete', 'Parceiro do site excluído'],
    ['site.partner.move', 'Parceiro do site reordenado'],
  ] as const;

  it.each(M9_ACTIONS)('labels the M9 action %s as "%s"', (action, label) => {
    expect(AUDIT_ACTIONS).toContain(action);
    expect(auditActionLabel(action)).toBe(label);
  });

  it.each([
    ['site_settings', 'Textos e fotos do site'],
    ['site_race', 'Corrida do site'],
    ['site_partner', 'Parceiro do site'],
  ])('labels the M9 entity %s as "%s"', (entity, label) => {
    expect(AUDIT_ENTITIES).toContain(entity);
    expect(auditEntityLabel(entity)).toBe(label);
  });
});

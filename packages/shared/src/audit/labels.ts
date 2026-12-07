/** pt-BR labels for the actions `recordAudit` writes, in the order the filter lists them. */
const ACTION_LABELS: Record<string, string> = {
  'user.invite': 'Convite enviado',
  'user.update': 'E-mail de login corrigido',
  'user.deactivate': 'Usuário desativado',
  'user.reactivate': 'Usuário reativado',
  'role.grant': 'Papel concedido',
  'role.revoke': 'Papel removido',
  'person.update': 'Pessoa atualizada',
  // M4 (spec M4-D18)
  'enrollment.submit': 'Inscrição enviada',
  'enrollment.update': 'Inscrição editada',
  'enrollment.start_review': 'Análise da inscrição iniciada',
  'enrollment.approve': 'Inscrição aprovada',
  'enrollment.reject': 'Inscrição recusada',
  'athlete.create': 'Atleta cadastrado',
  'athlete.update': 'Dados do atleta atualizados',
  'athlete.level_change': 'Nível alterado',
  'athlete.modality_add': 'Modalidade adicionada',
  'athlete.modality_end': 'Modalidade encerrada',
  'athlete.status_change': 'Situação do atleta alterada',
  'athlete.health_update': 'Dados de saúde atualizados',
  'athlete.socioeconomic_update': 'Dados socioeconômicos atualizados',
  'athlete.photo_update': 'Foto atualizada',
  'person.create': 'Pessoa cadastrada',
  'guardian.link': 'Responsável vinculado',
  'guardian.update': 'Responsável atualizado',
  'guardian.unlink': 'Responsável desvinculado',
  'document.upload': 'Documento enviado',
  'document.approve': 'Documento aprovado',
  'document.request_resubmission': 'Reenvio de documento solicitado',
  'catalog.create': 'Item do catálogo criado',
  'catalog.update': 'Item do catálogo atualizado',
  'catalog.deactivate': 'Item do catálogo desativado',
  'catalog.reactivate': 'Item do catálogo reativado',
  // M5 (spec M5-D18, M5-D23)
  'group.create': 'Grupo criado',
  'group.update': 'Grupo atualizado',
  'group.deactivate': 'Grupo desativado',
  'group.reactivate': 'Grupo reativado',
  'group.coach_add': 'Treinador(a) adicionado(a) ao grupo',
  'group.coach_remove': 'Treinador(a) removido(a) do grupo',
  'group.member_add': 'Atleta adicionado ao grupo',
  'group.member_remove': 'Atleta removido do grupo',
  'training.create': 'Treino criado',
  'training.update': 'Treino atualizado',
  'training.duplicate': 'Treino duplicado',
  'training.delete': 'Treino excluído',
  'assignment.create': 'Treino atribuído',
  'assignment.update': 'Treino agendado atualizado',
  'assignment.delete': 'Treino agendado excluído',
  'assignment.exclude': 'Atleta excluído do treino agendado',
  'assignment.restore': 'Atleta restaurado no treino agendado',
  // Comment edit and delete (DEV-172): the only audit rows that keep comment text.
  'feedback_comment.update': 'Comentário de treino editado',
  'feedback_comment.delete': 'Comentário de treino excluído',
  // M6 (spec M6-D10, D12, D14, D23)
  'attendance.open': 'Chamada aberta',
  'attendance.update': 'Marcação de presença alterada',
  'attendance.athlete_add': 'Atleta incluído na chamada',
  'attendance.athlete_remove': 'Atleta removido da chamada',
  'attendance.month_reopen': 'Mês de frequência reaberto',
  'attendance.month_close': 'Mês de frequência fechado',
  'attendance_justification.submit': 'Justificativa de falta enviada',
  'attendance_justification.decide': 'Justificativa de falta avaliada',
  'attendance_justification.cancel': 'Justificativa de falta cancelada',
  'settings.update': 'Configurações atualizadas',
  // M7 (spec M7-D38). A family's RSVP and join, seen markers and highlights are not audited.
  'event.create': 'Evento criado',
  'event.update': 'Evento atualizado',
  'event.cancel': 'Evento cancelado',
  'event.delete': 'Evento excluído',
  'event.convoke': 'Atletas convocados para o evento',
  'event.participation_remove': 'Atleta removido do evento',
  'event.rsvp_on_behalf': 'Presença no evento respondida pela equipe',
  'travel_authorization.upload': 'Autorização de viagem enviada',
  'travel_authorization.approve': 'Autorização de viagem aprovada',
  'travel_authorization.request_resubmission': 'Reenvio de autorização de viagem solicitado',
  'competition_result.create': 'Resultado de competição lançado',
  'competition_result.update': 'Resultado de competição atualizado',
  'competition_result.delete': 'Resultado de competição excluído',
  'personal_mark.create': 'Marca pessoal adicionada',
  'personal_mark.update': 'Marca pessoal atualizada',
  'personal_mark.delete': 'Marca pessoal excluída',
  'training_item.discipline_link': 'Prova do exercício alterada',
  'training_mark.review': 'Marca de treino revisada',
  'training_mark.review_remove': 'Revisão de marca de treino desfeita',
  'athlete.cbat_update': 'Dados da CBAt atualizados',
  'calendar_feed.create': 'Link da agenda criado',
  'calendar_feed.revoke': 'Link da agenda desativado',
};

/** pt-BR labels for the entities `recordAudit` writes (`entity` values in apps/api). */
const ENTITY_LABELS: Record<string, string> = {
  user: 'Usuário',
  person: 'Pessoa',
  athlete: 'Atleta',
  athlete_document: 'Documento do atleta',
  athlete_guardian: 'Responsável',
  enrollments: 'Inscrição',
  categories: 'Categoria',
  technical_levels: 'Nível técnico',
  modalities: 'Modalidade',
  disciplines: 'Prova',
  document_types: 'Tipo de documento',
  locations: 'Local',
  // M5 (DEV-166); the `entity` values of the groups and trainings modules.
  group: 'Grupo',
  training: 'Treino',
  assignment: 'Treino agendado',
  // M5 (DEV-172)
  feedback_comment: 'Comentário de treino',
  // M6 (DEV-188); the `entity` values the attendance and settings modules must write.
  attendance_session: 'Chamada',
  attendance_justification: 'Justificativa de falta',
  attendance_month: 'Mês de frequência',
  foundation_settings: 'Configurações da fundação',
  // M7 (DEV-218); the `entity` values the events, marks, athletes and calendar modules must write.
  event: 'Evento',
  event_participation: 'Participação em evento',
  travel_authorization: 'Autorização de viagem',
  competition_result: 'Resultado de competição',
  personal_mark: 'Marca pessoal',
  training_item: 'Exercício do treino',
  training_mark_review: 'Revisão de marca de treino',
  calendar_feed: 'Link da agenda',
};

export const AUDIT_ACTIONS: readonly string[] = Object.keys(ACTION_LABELS);
export const AUDIT_ENTITIES: readonly string[] = Object.keys(ENTITY_LABELS);

/** The pt-BR label of an action, or the raw code for one this version does not know. */
export function auditActionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

/** The pt-BR label of an audited entity, or the raw name for one this version does not know. */
export function auditEntityLabel(entity: string): string {
  return ENTITY_LABELS[entity] ?? entity;
}

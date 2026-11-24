/** pt-BR labels for the actions `recordAudit` writes in M3, in the order the filter lists them. */
const ACTION_LABELS: Record<string, string> = {
  'user.invite': 'Convite enviado',
  'user.update': 'E-mail de login corrigido',
  'user.deactivate': 'Usuário desativado',
  'user.reactivate': 'Usuário reativado',
  'role.grant': 'Papel concedido',
  'role.revoke': 'Papel removido',
  'person.update': 'Pessoa atualizada',
};

const ENTITY_LABELS: Record<string, string> = {
  user: 'Usuário',
  person: 'Pessoa',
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

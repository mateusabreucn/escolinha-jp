import {
  athleteStatusLabels,
  documentRequirementLabels,
  documentStatusLabels,
  enrollmentStatusLabels,
  guardianRelationshipLabels,
  sexLabels,
} from '../athletes/labels.js';
import { attendanceStatusLabels, justificationStatusLabels } from '../attendance/labels.js';
import {
  eventAccessLabels,
  eventTypeLabels,
  participationOriginLabels,
  rsvpLabels,
  travelAuthorizationStatusLabels,
} from '../events/labels.js';
import { postTypeLabels } from '../feed/labels.js';
import {
  competitionLevelLabels,
  markAuthorLabels,
  markContextLabels,
  qualificationLabels,
  resultPhaseLabels,
  resultStatusLabels,
  timingMethodLabels,
  trainingMarkReviewActionLabels,
} from '../marks/labels.js';
import { groupCoachRoleLabels, moodLabels, trainingModeLabels } from '../trainings/labels.js';

/**
 * pt-BR names of the fields `recordAudit` writes. A name is shared by every entity that records
 * the field (`title` is also a training's), so each label has to be right for all of them; the
 * few that are not are in `ENTITY_FIELD_LABELS`. `audit-completeness.test.ts` reads the real
 * `recordAudit` calls of `apps/api` and fails for a field that has no name here.
 */
export const AUDIT_FIELD_LABELS: Record<string, string> = {
  fullName: 'Nome',
  email: 'E-mail de login',
  role: 'Papel',
  status: 'Situação',
  // M5 comment edit (DEV-172): the text of a training comment.
  body: 'Texto',
  // M7 events.
  title: 'Título',
  type: 'Tipo',
  access: 'Acesso',
  startsAt: 'Início',
  endsAt: 'Término',
  location: 'Local',
  city: 'Cidade',
  state: 'UF',
  level: 'Nível',
  organizerName: 'Organizador',
  description: 'Descrição',
  infoUrl: 'Link de informações',
  resultsUrl: 'Link de resultados',
  showOnWebsite: 'Mostrar no site',
  countsForAttendance: 'Conta na frequência',
  requiresTravelAuthorization: 'Exige autorização de viagem',
  authorizationTemplateFileId: 'Modelo de autorização de viagem',
  cancelledAt: 'Cancelado em',
  cancelReason: 'Motivo do cancelamento',
  categoryIds: 'Categorias',
  // M7 competition settings.
  cbatClubCode: 'Código do clube na CBAt',
  cbatClubAcronym: 'Sigla do clube na CBAt',
  travelAuthorizationTemplateFileId: 'Modelo padrão de autorização de viagem',
  // M7 athlete CBAt data.
  cbatNumber: 'Nº de registro CBAt',
  cbatInscriptionValidUntil: 'Inscrição CBAt válida até',
  susCardNumber: 'Cartão SUS',
  // M7 participations, convocations and travel authorizations.
  rsvp: 'Resposta de presença',
  origin: 'Origem',
  eventId: 'Evento',
  athleteId: 'Atleta',
  participationId: 'Participação',
  groupIds: 'Grupos',
  athleteIds: 'Atletas',
  addedCount: 'Atletas adicionados',
  skippedCount: 'Atletas ignorados',
  version: 'Versão',
  reviewNote: 'Observação da análise',
  fileId: 'Arquivo',
  // M7 competition results.
  disciplineId: 'Prova',
  categoryId: 'Categoria',
  phase: 'Fase',
  heatNumber: 'Bateria',
  lane: 'Raia',
  bib: 'Número de peito',
  position: 'Colocação',
  mark: 'Marca',
  markValue: 'Valor da marca',
  timing: 'Cronometragem',
  wind: 'Vento',
  dqRule: 'Regra da desclassificação',
  qualification: 'Classificação',
  points: 'Pontos',
  attempts: 'Tentativas',
  notes: 'Observações',
  enteredAs: 'Lançado por',
  // M7 personal marks, training mark reviews and the item discipline link.
  date: 'Data',
  context: 'Contexto',
  competitionName: 'Nome da competição',
  itemId: 'Item do treino',
  setNumber: 'Série',
  action: 'Ação',
  originalValue: 'Valor original',
  correctedMark: 'Marca corrigida',
  correctedValue: 'Valor corrigido',
  reason: 'Motivo',

  // Everything below is DEV-179: the fields of M3, M4, M5, M6, M8 and M9 audits.
  // Shared by many entities.
  id: 'Identificador',
  name: 'Nome',
  active: 'Ativo',
  createdAt: 'Criado em',
  updatedAt: 'Atualizado em',
  deletedAt: 'Excluído em',
  note: 'Observação',
  comment: 'Comentário',
  kind: 'Tipo',
  label: 'Nome',
  count: 'Quantidade',
  quantity: 'Quantidade',
  phone: 'Telefone',
  cpf: 'CPF',
  rg: 'RG',
  birthDate: 'Data de nascimento',
  sex: 'Sexo',
  contactEmail: 'E-mail de contato',
  address: 'Endereço',
  code: 'Código',
  startTime: 'Hora de início',
  endTime: 'Hora de término',
  // People and addresses.
  addressZip: 'CEP',
  addressStreet: 'Rua',
  addressNumber: 'Número',
  addressComplement: 'Complemento',
  addressDistrict: 'Bairro',
  addressCity: 'Cidade',
  addressState: 'UF',
  photoFileId: 'Foto',
  personId: 'Pessoa',
  agreementAccepted: 'Termo aceito',
  // Groups (M5).
  color: 'Cor',
  recommendedLevelId: 'Nível técnico recomendado',
  recommendedCategoryId: 'Categoria recomendada',
  modalityIds: 'Modalidades',
  coachId: 'Treinador(a)',
  coachRole: 'Papel no grupo',
  joinedAt: 'Entrou em',
  leftAt: 'Saiu em',
  undone: 'Desfeito',
  // Trainings and assignments (M5).
  goal: 'Objetivo',
  mode: 'Modo',
  blockCount: 'Quantidade de blocos',
  itemCount: 'Quantidade de exercícios',
  pdfFileId: 'Arquivo PDF',
  sourceTrainingId: 'Treino de origem',
  trainingId: 'Treino',
  groupId: 'Grupo',
  locationId: 'Local',
  // Training answers and comments (M5).
  feedbackId: 'Resposta de treino',
  painLocation: 'Local da dor',
  hasPain: 'Teve dor',
  mood: 'Humor',
  rpe: 'Esforço percebido',
  completed: 'Treino concluído',
  results: 'Resultados',
  correctedText: 'Marca corrigida',
  reviewedAt: 'Revisado em',
  reviewedBy: 'Revisado por',
  // Athletes and guardians (M4).
  registrationNumber: 'Nº de matrícula',
  enrolledAt: 'Matriculado em',
  startedAt: 'Início em',
  endedAt: 'Encerrado em',
  technicalLevelId: 'Nível técnico',
  modalityId: 'Modalidade',
  enrollmentId: 'Inscrição',
  imageConsent: 'Uso de imagem autorizado',
  imageConsentAt: 'Uso de imagem autorizado em',
  schoolName: 'Escola',
  schoolGrade: 'Série escolar',
  bloodType: 'Tipo sanguíneo',
  allergies: 'Alergias',
  medicalNotes: 'Observações médicas',
  shirtSize: 'Tamanho da camisa',
  shortsSize: 'Tamanho do short',
  shoeSize: 'Número do calçado',
  emergencyContactName: 'Contato de emergência',
  emergencyContactPhone: 'Telefone do contato de emergência',
  familyIncomeRange: 'Faixa de renda familiar',
  householdSize: 'Pessoas na casa',
  schoolType: 'Tipo de escola',
  socialProgram: 'Programa social',
  guardianPersonId: 'Responsável',
  relationship: 'Parentesco',
  isPrimary: 'Responsável principal',
  // Enrollments and documents (M4).
  protocol: 'Protocolo',
  documents: 'Documentos',
  rejectionReason: 'Motivo da recusa',
  documentTypeId: 'Tipo de documento',
  expiresAt: 'Válido até',
  // Catalogs (M4).
  ageMin: 'Idade mínima',
  ageMax: 'Idade máxima',
  parentId: 'Item pai',
  sortOrder: 'Ordem',
  requirement: 'Exigência',
  validityMonths: 'Validade em meses',
  measurement: 'Medição',
  better: 'Melhor resultado',
  distanceM: 'Distância (m)',
  windMeasured: 'Vento medido',
  official: 'Prova oficial',
  minorsOnly: 'Só para menores',
  // Attendance (M6).
  assignmentId: 'Treino agendado',
  expected: 'Esperado na chamada',
  reopeningId: 'Reabertura',
  reopeningIds: 'Reaberturas',
  expiredReopeningId: 'Reabertura expirada',
  fromDate: 'De',
  toDate: 'Até',
  afterClose: 'Enviada após o fechamento',
  closedMonths: 'Meses fechados',
  month: 'Mês',
  closesAt: 'Fecha em',
  closedAt: 'Fechado em',
  lowAttendanceThreshold: 'Frequência mínima (%)',
  lowAttendanceMinDays: 'Mínimo de dias para o alerta de frequência',
  noticeEmail: 'E-mail de avisos da gestão',
  cnpj: 'CNPJ',
  // Posts (M8).
  commentsOpen: 'Comentários abertos',
  pinned: 'Fixada',
  isPublic: 'Exibida no site',
  important: 'Importante',
  targetCount: 'Destinatários',
  pollMultiple: 'Enquete com várias respostas',
  pollClosesAt: 'Enquete fecha em',
  pollClosedAt: 'Enquete encerrada em',
  imageCount: 'Quantidade de imagens',
  addedImageFileId: 'Imagem adicionada',
  removedImageFileId: 'Imagem removida',
  // Inventory and loans (M8).
  loanable: 'Pode ser emprestado',
  minQuantity: 'Estoque mínimo',
  variantId: 'Variação',
  movementId: 'Movimentação de estoque',
  lentAt: 'Emprestado em',
  returnedQuantity: 'Quantidade devolvida',
  lostQuantity: 'Quantidade perdida',
  returnedNow: 'Devolvido agora',
  lostNow: 'Perdido agora',
  lossNote: 'Observação da perda',
  // Public site (M9).
  activeCircuitYear: 'Ano do circuito em exibição',
  heroHeadline: 'Título de abertura',
  heroSubline: 'Subtítulo de abertura',
  heroImageFileId: 'Foto de abertura',
  aboutText: 'Texto "Quem somos"',
  aboutImageFileId: 'Foto "Quem somos"',
  aboutNumbers: 'Números "Quem somos"',
  directionsNote: 'Como chegar',
  instagramUrl: 'Instagram',
  whatsapp: 'WhatsApp',
  mapUrl: 'Link do mapa',
  openingHours: 'Horários de treino',
  showAbout: 'Mostrar "Quem somos"',
  showEvents: 'Mostrar eventos',
  showNews: 'Mostrar notícias',
  showPartners: 'Mostrar parceiros',
  showRaces: 'Mostrar corridas',
  sampleContent: 'Conteúdo de exemplo',
  isSample: 'Exemplo',
  logoFileId: 'Logo',
  linkUrl: 'Link',
  imageFileId: 'Imagem',
  circuitYear: 'Ano do circuito',
  raceDate: 'Data da corrida',
  registrationUrl: 'Link de inscrição',
  place: 'Local',
  fromYear: 'Do ano',
  toYear: 'Para o ano',
  raceIds: 'Corridas',
  resultDate: 'Data do resultado',

  // Enrollment form paths (`athlete.fullName`, `guardians.0.cpf`): see `auditFieldLabel`.
  'athlete.fullName': 'Atleta: nome',
  'athlete.cpf': 'Atleta: CPF',
  'athlete.rg': 'Atleta: RG',
  'athlete.birthDate': 'Atleta: data de nascimento',
  'athlete.sex': 'Atleta: sexo',
  'athlete.phone': 'Atleta: telefone',
  'athlete.email': 'Atleta: e-mail',
  'address.zip': 'Endereço: CEP',
  'address.street': 'Endereço: rua',
  'address.number': 'Endereço: número',
  'address.complement': 'Endereço: complemento',
  'address.district': 'Endereço: bairro',
  'address.city': 'Endereço: cidade',
  'address.state': 'Endereço: UF',
  'school.name': 'Escola: nome',
  'school.grade': 'Escola: série',
  'health.bloodType': 'Saúde: tipo sanguíneo',
  'health.allergies': 'Saúde: alergias',
  'health.medicalNotes': 'Saúde: observações médicas',
  'emergencyContact.name': 'Contato de emergência: nome',
  'emergencyContact.phone': 'Contato de emergência: telefone',
  'sizes.shirt': 'Tamanhos: camisa',
  'sizes.shorts': 'Tamanhos: short',
  'sizes.shoe': 'Tamanhos: calçado',
  'socioeconomic.familyIncomeRange': 'Dados socioeconômicos: faixa de renda familiar',
  'socioeconomic.householdSize': 'Dados socioeconômicos: pessoas na casa',
  'socioeconomic.schoolType': 'Dados socioeconômicos: tipo de escola',
  'socioeconomic.socialProgram': 'Dados socioeconômicos: programa social',
  'guardians.fullName': 'nome',
  'guardians.cpf': 'CPF',
  'guardians.relationship': 'parentesco',
  'guardians.phone': 'telefone',
  'guardians.email': 'e-mail',
};

/** Names that differ for one entity (`entity.field`); the rest use `AUDIT_FIELD_LABELS`. */
const ENTITY_FIELD_LABELS: Record<string, string> = {
  'site_partner.position': 'Ordem',
  'post.position': 'Ordem da imagem',
  'inventory_item.name': 'Nome do item',
  'inventory_variant.label': 'Nome da variação',
  'uniform_loan.note': 'Observação do empréstimo',
  'site_partner.kind': 'Grupo',
};

const GUARDIAN_PATH = /^guardians\.(\d+)\.(.+)$/;

/** Whether a field has a pt-BR name, as a plain field or as an enrollment form path. */
export function hasAuditFieldLabel(field: string): boolean {
  const guardian = GUARDIAN_PATH.exec(field);
  return guardian ? `guardians.${guardian[2]}` in AUDIT_FIELD_LABELS : field in AUDIT_FIELD_LABELS;
}

/**
 * The pt-BR name of an audited field, or the raw name for one this version does not know.
 * `entity` picks the name of the few fields that mean something else in one entity.
 */
export function auditFieldLabel(field: string, entity?: string): string {
  const own = entity ? ENTITY_FIELD_LABELS[`${entity}.${field}`] : undefined;
  if (own) return own;
  const guardian = GUARDIAN_PATH.exec(field);
  if (guardian) {
    const leaf = AUDIT_FIELD_LABELS[`guardians.${guardian[2]}`];
    return leaf ? `Responsável ${Number(guardian[1]) + 1}: ${leaf}` : field;
  }
  return AUDIT_FIELD_LABELS[field] ?? field;
}

const STORED_ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador(a)',
  management: 'Gestão',
  coach: 'Treinador(a)',
};

const USER_STATUS_LABELS: Record<string, string> = {
  invited: 'Convidado(a)',
  active: 'Ativo',
  inactive: 'Inativo',
};

/**
 * pt-BR labels of the coded values an audit row can hold, keyed by field (`role`) or by
 * `entity.field` when the same field is a different code in two entities (`status`).
 * `audit-completeness.test.ts` checks them against the pgEnum values of `apps/api`.
 */
const VALUE_LABELS: Record<string, Record<string, string>> = {
  role: { ...STORED_ROLE_LABELS, ...groupCoachRoleLabels },
  coachRole: groupCoachRoleLabels,
  'user.status': USER_STATUS_LABELS,
  'athlete.status': athleteStatusLabels,
  'enrollments.status': enrollmentStatusLabels,
  'athlete_document.status': documentStatusLabels,
  'attendance_session.status': attendanceStatusLabels,
  'attendance_justification.status': justificationStatusLabels,
  'competition_result.status': resultStatusLabels,
  'travel_authorization.status': travelAuthorizationStatusLabels,
  mode: trainingModeLabels,
  type: { ...eventTypeLabels, ...postTypeLabels },
  access: eventAccessLabels,
  rsvp: rsvpLabels,
  origin: participationOriginLabels,
  sex: sexLabels,
  relationship: guardianRelationshipLabels,
  context: markContextLabels,
  enteredAs: markAuthorLabels,
  phase: resultPhaseLabels,
  timing: timingMethodLabels,
  qualification: qualificationLabels,
  action: trainingMarkReviewActionLabels,
  level: competitionLevelLabels,
  mood: moodLabels,
  requirement: documentRequirementLabels,
  measurement: { time: 'Tempo', distance: 'Distância', height: 'Altura', points: 'Pontos' },
  better: { lower: 'Menor valor', higher: 'Maior valor' },
  kind: {
    individual: 'Individual',
    relay: 'Revezamento',
    combined: 'Prova combinada',
    realization: 'Realização',
    sponsor: 'Patrocínio',
    partner: 'Parceria',
    supervision: 'Supervisão',
    timing: 'Cronometragem',
    insurance: 'Seguro',
  },
};

/** The `entity.field` and `field` keys of `VALUE_LABELS`, for the completeness test. */
export const AUDIT_VALUE_LABEL_KEYS: readonly string[] = Object.keys(VALUE_LABELS);

/**
 * The pt-BR label of a coded value (`coach` of `role`, `approved` of `status`), or `undefined`
 * when the field holds no code this version knows. A value not in the map is not guessed.
 */
export function auditValueLabel(entity: string, field: string, value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  // An enrollment form path (`guardians.0.relationship`) holds the code of its last segment.
  const name = field.slice(field.lastIndexOf('.') + 1);
  return (VALUE_LABELS[`${entity}.${name}`] ?? VALUE_LABELS[name])?.[value];
}

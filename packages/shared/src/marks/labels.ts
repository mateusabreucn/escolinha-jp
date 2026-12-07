/** Enum values mirror spec M7 §6 S1 and S3 (and the schema). Labels are the only Portuguese here. */

export const DISCIPLINE_KINDS = ['individual', 'relay', 'combined'] as const;
export type DisciplineKind = (typeof DISCIPLINE_KINDS)[number];

export const RESULT_PHASES = [
  'heat',
  'qualification',
  'semifinal',
  'semifinal_by_time',
  'final',
  'final_by_time',
  'single',
] as const;
export type ResultPhase = (typeof RESULT_PHASES)[number];

export const RESULT_STATUSES = ['ok', 'dns', 'dnf', 'dq', 'nm'] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];

export const QUALIFICATION_KINDS = [
  'by_place',
  'by_time',
  'by_referee',
  'by_jury',
  'by_draw',
] as const;
export type QualificationKind = (typeof QUALIFICATION_KINDS)[number];

export const TIMING_METHODS = ['electronic', 'manual'] as const;
export type TimingMethod = (typeof TIMING_METHODS)[number];

export const MARK_CONTEXTS = ['training', 'competition'] as const;
export type MarkContext = (typeof MARK_CONTEXTS)[number];

export const MARK_AUTHORS = ['staff', 'family'] as const;
export type MarkAuthor = (typeof MARK_AUTHORS)[number];

export const TRAINING_MARK_REVIEW_ACTIONS = ['exclude', 'correct'] as const;
export type TrainingMarkReviewAction = (typeof TRAINING_MARK_REVIEW_ACTIONS)[number];

/** M7-D2. Events and personal marks of competitions outside the system share it. */
export const COMPETITION_LEVELS = [
  'municipal',
  'regional',
  'state',
  'national',
  'international',
  'school',
] as const;
export type CompetitionLevel = (typeof COMPETITION_LEVELS)[number];

/** Derived from a result, never stored (M7-D17). */
export const MEDALS = ['gold', 'silver', 'bronze'] as const;
export type Medal = (typeof MEDALS)[number];

/** One try of a horizontal jump or a throw (M7-D17). */
export const ATTEMPT_OUTCOMES = ['mark', 'foul', 'pass'] as const;
export type AttemptOutcome = (typeof ATTEMPT_OUTCOMES)[number];

export const resultPhaseLabels: Record<ResultPhase, string> = {
  heat: 'Eliminatória',
  qualification: 'Qualificação',
  semifinal: 'Semifinal',
  semifinal_by_time: 'Semifinal por tempo',
  final: 'Final',
  final_by_time: 'Final por tempo',
  single: 'Prova única',
};

export const resultStatusLabels: Record<ResultStatus, string> = {
  ok: 'Concluiu a prova',
  dns: 'Não iniciou',
  dnf: 'Não terminou',
  dq: 'Desclassificado',
  nm: 'Sem marca válida',
};

export const qualificationLabels: Record<QualificationKind, string> = {
  by_place: 'Classificado por colocação (Q)',
  by_time: 'Classificado por tempo (q)',
  by_referee: 'Classificado pelo árbitro (qR)',
  by_jury: 'Classificado pelo júri (qJ)',
  by_draw: 'Classificado por sorteio (qD)',
};

export const timingMethodLabels: Record<TimingMethod, string> = {
  electronic: 'Eletrônica',
  manual: 'Manual',
};

export const markContextLabels: Record<MarkContext, string> = {
  training: 'Treino',
  competition: 'Competição',
};

export const markAuthorLabels: Record<MarkAuthor, string> = {
  staff: 'Equipe',
  family: 'Atleta ou responsável',
};

export const trainingMarkReviewActionLabels: Record<TrainingMarkReviewAction, string> = {
  exclude: 'Não contar nos recordes',
  correct: 'Corrigir marca',
};

export const competitionLevelLabels: Record<CompetitionLevel, string> = {
  municipal: 'Municipal',
  regional: 'Regional',
  state: 'Estadual',
  national: 'Nacional',
  international: 'Internacional',
  school: 'Escolar',
};

export const medalLabels: Record<Medal, string> = {
  gold: 'Ouro',
  silver: 'Prata',
  bronze: 'Bronze',
};

export const attemptOutcomeLabels: Record<AttemptOutcome, string> = {
  mark: 'Marca válida',
  foul: 'Nulo',
  pass: 'Passou',
};

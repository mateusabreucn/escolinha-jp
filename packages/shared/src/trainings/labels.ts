/** Enum values mirror `docs/database/schema.dbml` (M5). Labels are the only Portuguese here. */

export const GROUP_COACH_ROLES = ['lead', 'assistant'] as const;
export type GroupCoachRole = (typeof GROUP_COACH_ROLES)[number];

export const TRAINING_MODES = ['prescribed', 'pdf'] as const;
export type TrainingMode = (typeof TRAINING_MODES)[number];

export const BLOCK_KINDS = ['warmup', 'drills', 'main', 'cooldown'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export const MOODS = ['exhausted', 'ok', 'good', 'great'] as const;
export type Mood = (typeof MOODS)[number];

export const groupCoachRoleLabels: Record<GroupCoachRole, string> = {
  lead: 'Treinador(a) responsável',
  assistant: 'Auxiliar',
};

export const trainingModeLabels: Record<TrainingMode, string> = {
  prescribed: 'Montado no sistema',
  pdf: 'PDF',
};

export const blockKindLabels: Record<BlockKind, string> = {
  warmup: 'Aquecimento',
  drills: 'Educativos',
  main: 'Parte principal',
  cooldown: 'Volta à calma',
};

export const moodLabels: Record<Mood, string> = {
  exhausted: 'Exausto(a)',
  ok: 'Normal',
  good: 'Bem',
  great: 'Ótimo',
};

/**
 * Who wrote a comment under an answer, as the thread shows it (M5-D12). Derived per comment, not
 * stored: the athlete themself, a linked guardian, management (admin included) or a coach.
 */
export const COMMENT_AUTHOR_ROLES = ['athlete', 'guardian', 'coach', 'management'] as const;
export type CommentAuthorRole = (typeof COMMENT_AUTHOR_ROLES)[number];

export const commentAuthorRoleLabels: Record<CommentAuthorRole, string> = {
  athlete: 'Atleta',
  guardian: 'Responsável',
  coach: 'Treinador(a)',
  management: 'Gestão',
};

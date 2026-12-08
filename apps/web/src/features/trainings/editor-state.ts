import type { PutApiTrainingsByIdContentData, Training, TrainingItem } from '@escolinha/api-client';
import {
  BLOCK_KINDS,
  trainingItemSchema,
  type BlockKind,
  type ResultMeasurement,
  type TrainingMode,
} from '@escolinha/shared';
import { resultMeasurementLabels } from './labels';

/** One item as the form holds it: every field is the text the coach typed. */
export interface ItemDraft {
  /** Local identity for React; the API replaces the whole content on save. */
  key: string;
  exercise: string;
  sets: string;
  reps: string;
  distance: string;
  target: string;
  rest: string;
  notes: string;
  recordsResult: boolean;
  resultMeasurement: ResultMeasurement | '';
  /** The discipline the repetitions count for; only on an item that records results. */
  disciplineId: string | null;
}

export interface BlockDraft {
  kind: BlockKind;
  items: ItemDraft[];
}

export interface EditorState {
  title: string;
  goal: string;
  notes: string;
  mode: TrainingMode;
  /** Always one block per kind, in `BLOCK_KINDS` order; the empty ones are not sent. */
  blocks: BlockDraft[];
}

type ContentBody = PutApiTrainingsByIdContentData['body'];
type ItemBody = NonNullable<NonNullable<ContentBody['blocks']>[number]['items']>[number];

let keyCounter = 0;
function nextKey(): string {
  keyCounter += 1;
  return `item-${keyCounter}`;
}

export function emptyItem(): ItemDraft {
  return {
    key: nextKey(),
    exercise: '',
    sets: '',
    reps: '',
    distance: '',
    target: '',
    rest: '',
    notes: '',
    recordsResult: false,
    resultMeasurement: '',
    disciplineId: null,
  };
}

const emptyBlocks = (): BlockDraft[] => BLOCK_KINDS.map((kind) => ({ kind, items: [] }));

export function emptyEditorState(): EditorState {
  return { title: '', goal: '', notes: '', mode: 'prescribed', blocks: emptyBlocks() };
}

export function draftFromItem(item: TrainingItem): ItemDraft {
  const measurement = item.recordsResult ? item.resultMeasurement : null;
  return {
    key: nextKey(),
    exercise: item.exercise,
    sets: item.sets === null ? '' : String(item.sets),
    reps: item.reps ?? '',
    distance: item.distance ?? '',
    target: item.target ?? '',
    rest: item.rest ?? '',
    notes: item.notes ?? '',
    recordsResult: item.recordsResult,
    resultMeasurement: measurement ?? '',
    disciplineId: item.recordsResult ? item.disciplineId : null,
  };
}

export function editorStateFromTraining(training: Training): EditorState {
  const blocks = emptyBlocks();
  for (const block of [...training.blocks].sort((a, b) => a.position - b.position)) {
    const slot = blocks.find((candidate) => candidate.kind === block.kind);
    const items = [...block.items].sort((a, b) => a.position - b.position).map(draftFromItem);
    slot?.items.push(...items);
  }
  return {
    title: training.title,
    goal: training.goal ?? '',
    notes: training.notes ?? '',
    mode: training.mode,
    blocks,
  };
}

const textOrNull = (value: string): string | null => {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

/** `null` for an empty box; `NaN` for text that is not a whole number (the schema refuses it). */
function setsOf(value: string): number | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : Number(trimmed);
}

function itemBody(item: ItemDraft, position: number): ItemBody {
  return {
    position,
    exercise: item.exercise.trim(),
    sets: setsOf(item.sets),
    reps: textOrNull(item.reps),
    distance: textOrNull(item.distance),
    target: textOrNull(item.target),
    rest: textOrNull(item.rest),
    notes: textOrNull(item.notes),
    recordsResult: item.recordsResult,
    ...(item.recordsResult && item.resultMeasurement !== ''
      ? // Always sent, `null` included: an item without the field keeps the stored link.
        { resultMeasurement: item.resultMeasurement, disciplineId: item.disciplineId }
      : {}),
  };
}

/** The body of `PUT /trainings/:id/content`: the mode and, for a prescribed one, every block. */
export function contentBody(state: EditorState): ContentBody {
  const blocks =
    state.mode === 'pdf'
      ? []
      : state.blocks
          .filter((block) => block.items.length > 0)
          .map((block, index) => ({
            kind: block.kind,
            position: index + 1,
            items: block.items.map((item, itemIndex) => itemBody(item, itemIndex + 1)),
          }));
  return { mode: state.mode, blocks };
}

export interface ItemErrors {
  exercise?: string;
  sets?: string;
  resultMeasurement?: string;
  text?: string;
}

const ITEM_ERROR_MESSAGES: Record<string, string> = {
  exercise: 'Informe o nome do exercício.',
  sets: 'Informe um número inteiro de séries, de 1 a 100.',
  resultMeasurement: 'Escolha o que medir: tempo, distância ou altura.',
};

/** Checks one item with the shared schema, the rules the API applies, in pt-BR. */
export function validateItem(item: ItemDraft): ItemErrors {
  const parsed = trainingItemSchema.safeParse(itemBody(item, 1));
  if (parsed.success) return {};
  const errors: ItemErrors = {};
  for (const issue of parsed.error.issues) {
    const field = String(issue.path[0]);
    if (field === 'exercise' || field === 'sets' || field === 'resultMeasurement') {
      errors[field] ??= ITEM_ERROR_MESSAGES[field];
    } else {
      errors.text ??= 'Um dos textos está longo demais.';
    }
  }
  return errors;
}

/** The body of `PATCH /trainings/:id`: what stays editable even after the first answer. */
export function fieldsBody(state: EditorState) {
  return {
    title: state.title.trim(),
    goal: textOrNull(state.goal),
    notes: textOrNull(state.notes),
  };
}

export function moveItem(
  blocks: BlockDraft[],
  kind: BlockKind,
  index: number,
  delta: -1 | 1,
): BlockDraft[] {
  return blocks.map((block) => {
    const target = index + delta;
    if (block.kind !== kind || target < 0 || target >= block.items.length) return block;
    const items = [...block.items];
    const [moved] = items.splice(index, 1);
    if (moved) items.splice(target, 0, moved);
    return { ...block, items };
  });
}

/** The short line under an exercise name: only the fields that were filled in. */
export function itemSummary(item: ItemDraft): string {
  return [
    item.sets.trim() !== '' ? `Séries: ${item.sets.trim()}` : null,
    item.reps.trim() !== '' ? `Repetições: ${item.reps.trim()}` : null,
    item.distance.trim() !== '' ? `Distância: ${item.distance.trim()}` : null,
    item.target.trim() !== '' ? `Meta: ${item.target.trim()}` : null,
    item.rest.trim() !== '' ? `Descanso: ${item.rest.trim()}` : null,
    item.recordsResult && item.resultMeasurement !== ''
      ? `Registra resultado: ${resultMeasurementLabels[item.resultMeasurement]}`
      : null,
  ]
    .filter((part) => part !== null)
    .join(' · ');
}

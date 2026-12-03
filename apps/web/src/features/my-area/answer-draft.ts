import type { Feedback, PutApiAssignmentsByIdFeedbackByAthleteIdData } from '@escolinha/api-client';
import { parseMark, type Mood } from '@escolinha/shared';
import type { RecordedItem } from '@/features/trainings/recorded-items';

type AnswerBody = PutApiAssignmentsByIdFeedbackByAthleteIdData['body'];

/** The form as the athlete or guardian has it: `''` is "not chosen" or an empty box. */
export interface AnswerDraft {
  completed: 'yes' | 'no' | '';
  rpe: string;
  mood: Mood | '';
  pain: 'yes' | 'no' | '';
  painLocation: string;
  comment: string;
  /** The typed mark of each repetition, by `markKey`. */
  marks: Record<string, string>;
}

export function markKey(itemId: string, repetition: number): string {
  return `${itemId}:${repetition}`;
}

const yesNo = (value: boolean | null): 'yes' | 'no' | '' => {
  if (value === null) return '';
  return value ? 'yes' : 'no';
};

export function draftOf(feedback: Feedback | null): AnswerDraft {
  return {
    completed: yesNo(feedback?.completed ?? null),
    rpe: feedback?.rpe ? String(feedback.rpe) : '',
    mood: feedback?.mood ?? '',
    pain: yesNo(feedback?.hasPain ?? null),
    painLocation: feedback?.painLocation ?? '',
    comment: feedback?.comment ?? '',
    marks: Object.fromEntries(
      (feedback?.results ?? []).map((result) => [
        markKey(result.itemId, result.setNumber),
        result.text ?? '',
      ]),
    ),
  };
}

/** One filled repetition, as sent, with what is needed to find it again in a refusal. */
export interface SentMark {
  item: RecordedItem;
  repetition: number;
  text: string;
}

/** The filled repetitions in the order they are sent; empty ones are left out (M5-D7). */
export function sentMarks(draft: AnswerDraft, items: RecordedItem[]): SentMark[] {
  return items.flatMap((item) =>
    Array.from({ length: item.repetitions }, (_, index) => index + 1)
      .map((repetition) => ({
        item,
        repetition,
        text: (draft.marks[markKey(item.itemId, repetition)] ?? '').trim(),
      }))
      .filter((mark) => mark.text !== ''),
  );
}

/** The body of `PUT …/feedback/:athleteId`. It replaces the whole answer (M5-D13). */
export function answerBody(
  draft: AnswerDraft & { completed: 'yes' | 'no' },
  marks: SentMark[],
): AnswerBody {
  return {
    completed: draft.completed === 'yes',
    rpe: draft.rpe === '' ? null : Number(draft.rpe),
    ...(draft.mood !== '' && { mood: draft.mood }),
    hasPain: draft.pain === '' ? null : draft.pain === 'yes',
    painLocation: draft.pain === 'yes' ? draft.painLocation.trim() || null : null,
    comment: draft.comment.trim() || null,
    results: marks.map((mark) => ({
      itemId: mark.item.itemId,
      setNumber: mark.repetition,
      text: mark.text,
    })),
  };
}

/**
 * The field an `invalid_mark` refusal is about, or `null` when it cannot be told. The error body
 * carries only the code and the message, which names the exercise and the repetition. Two
 * exercises may share a name: the API refuses the first bad mark in the order sent, so among
 * them it is the first one the shared parser (the API's own) does not read. Nothing here blocks
 * or accepts a mark: it only places the API's refusal.
 */
export function refusedMarkKey(message: string, marks: SentMark[]): string | null {
  const named = marks.filter((mark) =>
    message.includes(`"${mark.item.exercise}", repetição ${mark.repetition}.`),
  );
  const refused =
    named.length > 1
      ? named.find((mark) => !parseMark(mark.text, mark.item.measurement).ok)
      : named[0];
  return refused ? markKey(refused.item.itemId, refused.repetition) : null;
}

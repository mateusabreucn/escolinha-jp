import type { Feedback, Training } from '@escolinha/api-client';
import { formatMark, moodLabels, parseMark, type ResultMeasurement } from '@escolinha/shared';
import { formatDateTime } from '@/lib/format-date-time';
import { recordedItems } from './recorded-items';

type Result = Feedback['results'][number];

interface MarkGroup {
  key: string;
  exercise: string;
  /** `null` for marks whose item is not in the training: shown as typed. */
  measurement: ResultMeasurement | null;
  results: Result[];
}

/** The stored text as a mark reads in pt-BR. Display only: the API already accepted it. */
function displayMark(text: string, measurement: ResultMeasurement | null): string {
  if (measurement === null) return text;
  const mark = parseMark(text, measurement);
  return mark.ok ? formatMark(mark.value, measurement) : text;
}

function painText(feedback: Feedback): string | null {
  if (feedback.hasPain === null) return null;
  if (!feedback.hasPain) return 'Dor: não';
  return `Dor: ${feedback.painLocation ?? 'sim'}`;
}

/** The marks by exercise, in the training's order; any whose item is not there stay as typed. */
function marksByExercise(results: Result[], blocks: Training['blocks']) {
  const items = recordedItems(blocks);
  const groups: MarkGroup[] = items.map((item) => ({
    key: item.itemId,
    exercise: item.exercise,
    measurement: item.measurement,
    results: results.filter((result) => result.itemId === item.itemId),
  }));
  const others = results.filter((result) => !items.some((item) => item.itemId === result.itemId));
  if (others.length > 0) {
    groups.push({
      key: 'others',
      exercise: 'Outros exercícios',
      measurement: null,
      results: others,
    });
  }
  return groups.filter((group) => group.results.length > 0);
}

/**
 * A sent answer as text, with only what was filled in. Pain and the comment are health-adjacent:
 * they are shown to who the API sends them to, and nowhere else (M5-D14).
 */
export function AnswerDetails({
  feedback,
  blocks,
}: {
  feedback: Feedback;
  blocks: Training['blocks'];
}) {
  const pain = painText(feedback);
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="flex flex-wrap gap-x-4">
        {feedback.rpe !== null && <span>Esforço: {feedback.rpe} de 10</span>}
        {feedback.mood && <span>Humor: {moodLabels[feedback.mood]}</span>}
      </p>
      {pain !== null && <p className="wrap-anywhere">{pain}</p>}
      {feedback.comment && (
        <p className="whitespace-pre-line wrap-anywhere">Comentário: {feedback.comment}</p>
      )}
      {marksByExercise(feedback.results, blocks).map((group) => (
        <div key={group.key} className="flex flex-col gap-1">
          <p className="wrap-anywhere font-medium">{group.exercise}</p>
          <ul aria-label={`Marcas em ${group.exercise}`} className="flex flex-wrap gap-x-4 gap-y-1">
            {[...group.results]
              .sort((a, b) => a.setNumber - b.setNumber)
              .map((result) => (
                <li key={`${result.itemId}-${result.setNumber}`}>
                  Repetição {result.setNumber}:{' '}
                  <span className="wrap-anywhere font-semibold">
                    {displayMark(result.text ?? '', group.measurement)}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        Enviada em {formatDateTime(feedback.updatedAt)}
      </p>
    </div>
  );
}

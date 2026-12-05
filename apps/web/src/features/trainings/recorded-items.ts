import type { Training } from '@escolinha/api-client';
import type { ResultMeasurement } from '@escolinha/shared';

/** An item that asks for marks (M5-D7), with how many repetitions it has. */
export interface RecordedItem {
  itemId: string;
  exercise: string;
  measurement: ResultMeasurement;
  repetitions: number;
}

/** The items that record a result, in the order the training lists them. */
export function recordedItems(blocks: Training['blocks']): RecordedItem[] {
  return [...blocks]
    .sort((a, b) => a.position - b.position)
    .flatMap((block) => [...block.items].sort((a, b) => a.position - b.position))
    .filter(
      (item): item is typeof item & { resultMeasurement: ResultMeasurement } =>
        item.recordsResult && Boolean(item.resultMeasurement),
    )
    .map((item) => ({
      itemId: item.id,
      exercise: item.exercise,
      measurement: item.resultMeasurement,
      repetitions: item.sets ?? 1,
    }));
}

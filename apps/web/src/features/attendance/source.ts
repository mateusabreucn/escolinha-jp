/**
 * What a roll call is taken on (M7-D34). On the phone, a stored roll call or a queued mark without
 * `source` is a training one, written as the M6 code wrote it and read through its `assignmentId`;
 * an event day carries `source` and no `assignmentId`. IndexedDB keeps its version and stores.
 */
export interface EventSource {
  kind: 'event';
  eventId: string;
  date: string;
}

export type RollCallTarget = { kind: 'training'; assignmentId: string } | EventSource;

export interface SourceFields {
  assignmentId?: string;
  source?: EventSource;
}

/** `null` for an entry that names no source this version knows. */
export function targetOf({ assignmentId, source }: SourceFields): RollCallTarget | null {
  if (source !== undefined) {
    const known =
      source?.kind === 'event' &&
      typeof source.eventId === 'string' &&
      typeof source.date === 'string';
    return known ? source : null;
  }
  return typeof assignmentId === 'string' ? { kind: 'training', assignmentId } : null;
}

/** The fields to store for a target: a training entry keeps the shape of M6. */
export function sourceFields(target: RollCallTarget): SourceFields {
  return target.kind === 'training'
    ? { assignmentId: target.assignmentId }
    : { source: { kind: 'event', eventId: target.eventId, date: target.date } };
}

/** One string per roll call, for query keys and comparisons. */
export function targetKey(target: RollCallTarget): string {
  return target.kind === 'training'
    ? target.assignmentId
    : `evento:${target.eventId}:${target.date}`;
}

export function isOfTarget(entry: SourceFields, target: RollCallTarget): boolean {
  const own = targetOf(entry);
  return own !== null && own.kind === target.kind && targetKey(own) === targetKey(target);
}

/** The roll call screen of a target. */
export function targetPath(target: RollCallTarget): string {
  return target.kind === 'training'
    ? `/chamada/${target.assignmentId}`
    : `/chamada/evento/${encodeURIComponent(target.eventId)}/${encodeURIComponent(target.date)}`;
}

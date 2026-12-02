import type { ReactNode } from 'react';
import { NOT_GIVEN } from './labels';

/** A read-only list of facts about an athlete: no field, nothing to change. */
export function Details({ children }: { children: ReactNode }) {
  return <dl className="flex flex-col gap-3">{children}</dl>;
}

/** One fact; `null` or an empty text reads "Não informado". Typed line breaks are kept. */
export function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-sm text-muted-foreground">{term}</dt>
      <dd className="min-w-0 whitespace-pre-line break-words">{children || NOT_GIVEN}</dd>
    </div>
  );
}

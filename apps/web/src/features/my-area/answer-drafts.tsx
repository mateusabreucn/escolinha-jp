import { createContext, use, useState, type ReactNode } from 'react';
import type { AnswerDraft } from './answer-draft';

/** An answer form as it stands: the typed draft, the answer it was based on, and if it was touched. */
export interface FormState {
  draft: AnswerDraft;
  basedOn: string;
  dirty: boolean;
}

/** The unsent drafts of one "Minha área" visit, by `draftKey`. */
type Drafts = Map<string, FormState>;

const DraftsContext = createContext<Drafts | null>(null);

export const draftKey = (athleteId: string, assignmentId: string) => `${athleteId}:${assignmentId}`;

/**
 * Keeps what was typed in an answer while the athlete looks at another tab, goes back to the week
 * or opens another training, as "Dados" does by staying mounted. It lives in memory, only while
 * "Minha área" is open: leaving it, or signing out, drops every draft.
 */
export function AnswerDrafts({ children }: { children: ReactNode }) {
  const [drafts] = useState<Drafts>(() => new Map());
  return <DraftsContext value={drafts}>{children}</DraftsContext>;
}

/** The drafts of the visit; `null` outside it, where nothing is kept. */
export function useAnswerDrafts(): Drafts | null {
  return use(DraftsContext);
}

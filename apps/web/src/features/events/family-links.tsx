import { useLocation } from 'react-router';
import type { BackLink } from '@/components/ui/page-header';
import { myAreaPath, useActingContext } from '@/features/my-area/use-acting-context';

/** What the Agenda passes to the event page, so that the way back lands where it left from. */
export interface AgendaState {
  athleteId: string;
  week?: string;
}

export function useAgendaState(): AgendaState | null {
  const state = useLocation().state as Partial<AgendaState> | null;
  return state?.athleteId ? (state as AgendaState) : null;
}

/**
 * The way back to "Minha área" → "Agenda": of the athlete the visitor came from, else of one of the athletes on
 * the event (the remembered one first).
 */
export function useBackToAgenda(athleteIds: readonly string[] = []): BackLink {
  const from = useAgendaState();
  const { defaultAthleteId } = useActingContext();
  const athleteId =
    from?.athleteId ??
    (defaultAthleteId !== null && athleteIds.includes(defaultAthleteId)
      ? defaultAthleteId
      : (athleteIds[0] ?? defaultAthleteId));
  const week = from?.week ? `&week=${from.week}` : '';
  return {
    to: athleteId ? `${myAreaPath(athleteId)}?aba=agenda${week}` : '/minha-area',
    label: 'Voltar à agenda',
  };
}

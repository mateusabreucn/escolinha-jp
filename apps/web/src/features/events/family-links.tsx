import { Link, useLocation } from 'react-router';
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
 * "Minha área" → "Agenda": of the athlete the visitor came from, else of one of the athletes on
 * the event (the remembered one first).
 */
export function BackToAgenda({ athleteIds = [] }: { athleteIds?: readonly string[] }) {
  const from = useAgendaState();
  const { defaultAthleteId } = useActingContext();
  const athleteId =
    from?.athleteId ??
    (defaultAthleteId !== null && athleteIds.includes(defaultAthleteId)
      ? defaultAthleteId
      : (athleteIds[0] ?? defaultAthleteId));
  const week = from?.week ? `&week=${from.week}` : '';
  return (
    <Link
      to={athleteId ? `${myAreaPath(athleteId)}?aba=agenda${week}` : '/minha-area'}
      className="flex min-h-11 items-center self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      Voltar à agenda
    </Link>
  );
}

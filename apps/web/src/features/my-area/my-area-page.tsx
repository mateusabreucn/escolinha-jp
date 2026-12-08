import { can } from '@escolinha/shared';
import { useEffect } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router';
import { AthleteProfile, type ExtraTab } from '@/features/athletes/athlete-profile';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { AgendaNews, AgendaTab } from './agenda-tab';
import { AGENDA_TAB_LABEL } from './training-labels';
import { myAreaPath, rememberAthleteId, useActingContext } from './use-acting-context';

/** `/minha-area`: goes to the remembered athlete, or the first one the user acts for. */
export function MyAreaRedirect() {
  const { defaultAthleteId } = useActingContext();
  if (defaultAthleteId === null) {
    return (
      <p role="status" className="mx-auto max-w-2xl text-sm text-muted-foreground">
        Você não tem uma área para acessar.
      </p>
    );
  }
  return <Navigate to={myAreaPath(defaultAthleteId)} replace />;
}

/** "Agenda" (M7-D14) for whoever may read the athlete's week; the API checks again. */
function useAgendaTabs(athleteId: string): ExtraTab[] {
  const { actor } = useCurrentActor();
  if (actor === null || !can(actor, 'athleteWeek.read', { athleteId })) return [];
  return [
    {
      id: 'agenda',
      label: AGENDA_TAB_LABEL,
      badge: <AgendaNews athleteId={athleteId} />,
      content: <AgendaTab key={athleteId} athleteId={athleteId} />,
    },
  ];
}

/**
 * `/minha-area/:athleteId`: the athlete's profile for the athlete themself and their guardians.
 * The id comes from the URL so a link works on another device; the API decides who may read it.
 */
export function MyAreaPage() {
  const { athleteId } = useParams();
  const { entries } = useActingContext();
  const known = entries.some((entry) => entry.athleteId === athleteId);
  const extraTabs = useAgendaTabs(athleteId ?? '');
  const [params] = useSearchParams();

  useEffect(() => {
    if (athleteId !== undefined && known) rememberAthleteId(athleteId);
  }, [athleteId, known]);

  // The tab was "Treinos" until M7: saved links keep working.
  if (params.get('aba') === 'treinos') {
    const search = new URLSearchParams(params);
    search.set('aba', 'agenda');
    return <Navigate to={{ search: search.toString() }} replace />;
  }

  // The documents (M4-17) and attendance (M6-9) tabs are profile tabs, so they show here too.
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      {athleteId !== undefined && (
        <AthleteProfile key={athleteId} athleteId={athleteId} extraTabs={extraTabs} />
      )}
    </div>
  );
}

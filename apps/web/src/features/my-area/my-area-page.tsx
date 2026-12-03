import { can } from '@escolinha/shared';
import { useEffect } from 'react';
import { Navigate, useParams } from 'react-router';
import { AthleteProfile, type ExtraTab } from '@/features/athletes/athlete-profile';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { TRAININGS_TAB_LABEL } from './training-labels';
import { TrainingsNews, TrainingsTab } from './trainings-tab';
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

/** "Treinos" (M5 spec §4.2) for whoever may read the athlete's week; the API checks again. */
function useTrainingsTabs(athleteId: string): ExtraTab[] {
  const { actor } = useCurrentActor();
  if (actor === null || !can(actor, 'athleteWeek.read', { athleteId })) return [];
  return [
    {
      id: 'treinos',
      label: TRAININGS_TAB_LABEL,
      badge: <TrainingsNews athleteId={athleteId} />,
      content: <TrainingsTab key={athleteId} athleteId={athleteId} />,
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
  const extraTabs = useTrainingsTabs(athleteId ?? '');

  useEffect(() => {
    if (athleteId !== undefined && known) rememberAthleteId(athleteId);
  }, [athleteId, known]);

  // The documents tab (M4-17, DEV-136) joins the profile tabs, so it shows here with no change.
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      {athleteId !== undefined && (
        <AthleteProfile key={athleteId} athleteId={athleteId} extraTabs={extraTabs} />
      )}
    </div>
  );
}

import { can } from '@escolinha/shared';
import { useEffect } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router';
import { Page } from '@/components/ui/page';
import { AthleteProfile, type ExtraTab } from '@/features/athletes/athlete-profile';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { AgendaNews, AgendaTab } from './agenda-tab';
import { AnswerDrafts } from './answer-drafts';
import { AGENDA_TAB_LABEL } from './training-labels';
import { UNIFORMS_TAB_ID, UNIFORMS_TAB_LABEL, UniformsTab } from './uniforms-tab';
import { myAreaPath, rememberAthleteId, useActingContext } from './use-acting-context';
import { useAthleteLoans } from './use-athlete-loans';

const MY_AREA_TITLE = 'Minha área';

/** `/minha-area`: goes to the remembered athlete, or the first one the user acts for. */
export function MyAreaRedirect() {
  const { defaultAthleteId } = useActingContext();
  if (defaultAthleteId === null) {
    return (
      <Page title={MY_AREA_TITLE}>
        <p role="status" className="text-sm text-muted-foreground">
          Você não tem uma área para acessar.
        </p>
      </Page>
    );
  }
  return <Navigate to={myAreaPath(defaultAthleteId)} replace />;
}

/** "Agenda" (M7-D14) and "Uniformes" (M8-D20) for whoever may read them; the API checks again. */
function useMyAreaTabs(athleteId: string, requestedTab: string | null): ExtraTab[] {
  const { actor } = useCurrentActor();
  const canReadLoans = actor !== null && can(actor, 'athleteLoans.read', { athleteId });
  const loans = useAthleteLoans(athleteId, canReadLoans);

  if (actor === null) return [];

  const tabs: ExtraTab[] = [];
  if (can(actor, 'athleteWeek.read', { athleteId })) {
    tabs.push({
      id: 'agenda',
      label: AGENDA_TAB_LABEL,
      badge: <AgendaNews athleteId={athleteId} />,
      content: <AgendaTab key={athleteId} athleteId={athleteId} />,
    });
  }

  const hasLoans = (loans.data?.items.length ?? 0) > 0;
  const showUniformsTab =
    canReadLoans &&
    (hasLoans || (requestedTab === UNIFORMS_TAB_ID && (loans.isPending || loans.isError)));
  if (showUniformsTab) {
    tabs.push({
      id: UNIFORMS_TAB_ID,
      label: UNIFORMS_TAB_LABEL,
      content: <UniformsTab key={athleteId} query={loans} />,
    });
  }

  return tabs;
}

/**
 * `/minha-area/:athleteId`: the athlete's profile for the athlete themself and their guardians.
 * The id comes from the URL so a link works on another device; the API decides who may read it.
 */
export function MyAreaPage() {
  const { athleteId } = useParams();
  const { entries } = useActingContext();
  const known = entries.some((entry) => entry.athleteId === athleteId);
  const [params] = useSearchParams();
  const extraTabs = useMyAreaTabs(athleteId ?? '', params.get('aba'));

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
  if (athleteId === undefined) return null;
  return (
    <AnswerDrafts>
      <AthleteProfile
        key={athleteId}
        athleteId={athleteId}
        extraTabs={extraTabs}
        fallbackTitle={MY_AREA_TITLE}
      />
    </AnswerDrafts>
  );
}

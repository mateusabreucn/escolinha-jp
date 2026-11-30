import { getApiAthletesByIdOptions } from '@escolinha/api-client';
import { can, formatRegistration, type Actor } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { cn } from '@/lib/utils';
import { HistoryTab } from './history-tab';
import { NOT_FOUND, NO_ACCESS } from './labels';
import { PersonalDataTab } from './personal-data-tab';
import { SportTab } from './sport-tab';
import { StatusBadge } from './status-badge';

type TabId = 'dados' | 'esporte' | 'historico';

interface TabDefinition {
  id: TabId;
  label: string;
  /** The tab is shown only when `can()` allows it for this athlete. */
  visible: (actor: Actor, athleteId: string) => boolean;
}

/** Later tabs (health, socioeconomic, guardians, documents) are added here with their own `can()`. */
const TABS: readonly TabDefinition[] = [
  {
    id: 'dados',
    label: 'Dados',
    visible: (actor, athleteId) => can(actor, 'athletes.read', { athleteId }),
  },
  {
    id: 'esporte',
    label: 'Esporte',
    visible: (actor, athleteId) => can(actor, 'athletes.read', { athleteId }),
  },
  {
    id: 'historico',
    label: 'Histórico',
    visible: (actor, athleteId) => can(actor, 'athletes.readHistory', { athleteId }),
  },
];

function Message({ children }: { children: string }) {
  return <p role="alert">{children}</p>;
}

/**
 * One athlete's profile, for whoever `can()` lets read it: management and admin from "Atletas",
 * the athlete and their guardians from "Minha área" (M4-15). It takes only the athlete id.
 */
export function AthleteProfile({ athleteId }: { athleteId: string }) {
  const { actor, status } = useCurrentActor();
  const [selected, setSelected] = useState<TabId>('dados');
  const athlete = useQuery({
    ...getApiAthletesByIdOptions({ path: { id: athleteId } }),
    enabled: actor !== null,
    retry: false,
  });

  const loading = (
    <p role="status" className="text-sm text-muted-foreground">
      Carregando…
    </p>
  );
  if (status === 'loading') return loading;
  if (actor === null) return <Message>{NO_ACCESS}</Message>;
  if (athlete.isPending) return loading;
  if (athlete.isError) {
    const code = readApiError(athlete.error)?.code;
    if (code === 'not_found') return <Message>{NOT_FOUND}</Message>;
    if (code === 'forbidden') return <Message>{NO_ACCESS}</Message>;
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p>Não foi possível carregar o atleta.</p>
        <Button type="button" variant="outline" onClick={() => void athlete.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  const profile = athlete.data;
  const tabs = TABS.filter((tab) => tab.visible(actor, athleteId));
  const current = tabs.find((tab) => tab.id === selected) ?? tabs[0];
  const canManage = can(actor, 'athletes.manageSport', { athleteId });

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="break-words text-2xl font-semibold">{profile.fullName}</h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">
            {formatRegistration(profile.registrationNumber)}
          </span>
          <StatusBadge status={profile.status} />
        </div>
      </header>
      <div
        role="tablist"
        aria-label="Seções do perfil"
        className="-mx-4 flex overflow-x-auto border-b border-border px-4"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`athlete-tab-${tab.id}`}
            aria-selected={current?.id === tab.id}
            aria-controls={`athlete-panel-${tab.id}`}
            className={cn(
              'min-h-11 min-w-24 flex-1 whitespace-nowrap border-b-2 px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary',
              current?.id === tab.id
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
            onClick={() => setSelected(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) => {
        const active = current?.id === tab.id;
        // "Dados" stays mounted so a half-typed form survives a visit to another tab; the others
        // load only when opened.
        if (!active && tab.id !== 'dados') return null;
        return (
          <div
            key={tab.id}
            role="tabpanel"
            id={`athlete-panel-${tab.id}`}
            aria-label={tab.label}
            hidden={!active}
          >
            {tab.id === 'dados' && <PersonalDataTab profile={profile} actor={actor} />}
            {tab.id === 'esporte' && <SportTab profile={profile} canManage={canManage} />}
            {tab.id === 'historico' && <HistoryTab athleteId={athleteId} />}
          </div>
        );
      })}
    </div>
  );
}

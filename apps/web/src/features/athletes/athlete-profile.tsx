import { getApiAthletesByIdOptions } from '@escolinha/api-client';
import { can, formatRegistration, isMinorOn, type Actor } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { formWidth, Page, PageColumns } from '@/components/ui/page';
import type { BackLink } from '@/components/ui/page-header';
import { TabBar } from '@/components/ui/tab-bar';
import { AthleteAttendance } from '@/features/attendance/athlete-attendance';
import { ATTENDANCE_TAB_LABEL } from '@/features/attendance/labels';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { todayInBrazil } from '@/lib/format-day';
import { cn } from '@/lib/utils';
import { AthleteInvite } from './athlete-invite';
import { CbatSection } from './cbat-section';
import { DocumentsTab } from '@/features/documents/documents-tab';
import { AthleteLoansSection } from '@/features/inventory/athlete-loans-section';
import { MARKS_TAB_LABEL } from '@/features/marks/labels';
import { MarksTab } from '@/features/marks/marks-tab';
import { AthletePhoto } from './athlete-photo';
import { CoachProfileView } from './coach-profile-view';
import { GuardiansTab } from './guardians-tab';
import { HealthTab } from './health-tab';
import { HistoryTab } from './history-tab';
import { NOT_FOUND, NO_ACCESS } from './labels';
import { PersonalDataTab } from './personal-data-tab';
import { SocioeconomicTab } from './socioeconomic-tab';
import { SportTab } from './sport-tab';
import { StatusBadge } from './status-badge';

type TabId =
  | 'dados'
  | 'esporte'
  | 'marcas'
  | 'frequencia'
  | 'saude'
  | 'socioeconomico'
  | 'responsaveis'
  | 'documentos'
  | 'historico';

interface TabDefinition {
  id: TabId;
  label: string;
  /** The tab is shown only when `can()` allows it for this athlete. */
  visible: (actor: Actor, athleteId: string) => boolean;
}

/** Each tab shows only when its own `can()` allows it; the documents tab is the folder (M4-17). */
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
    id: 'marcas',
    label: MARKS_TAB_LABEL,
    visible: (actor, athleteId) => can(actor, 'athleteMarks.read', { athleteId }),
  },
  {
    id: 'frequencia',
    label: ATTENDANCE_TAB_LABEL,
    visible: (actor, athleteId) => can(actor, 'attendance.readAthlete', { athleteId }),
  },
  {
    id: 'saude',
    label: 'Saúde',
    visible: (actor, athleteId) => can(actor, 'athleteHealth.read', { athleteId }),
  },
  {
    id: 'socioeconomico',
    label: 'Socioeconômico',
    visible: (actor, athleteId) => can(actor, 'athleteSocioeconomic.read', { athleteId }),
  },
  {
    id: 'responsaveis',
    label: 'Responsáveis',
    visible: (actor, athleteId) => can(actor, 'guardians.read', { athleteId }),
  },
  {
    id: 'documentos',
    label: 'Documentos',
    visible: (actor, athleteId) => can(actor, 'documents.read', { athleteId }),
  },
  {
    id: 'historico',
    label: 'Histórico',
    visible: (actor, athleteId) => can(actor, 'athletes.readHistory', { athleteId }),
  },
];

/** Grows, so an empty state inside can sit in the middle of the page. */
const PANEL = 'flex flex-1 flex-col gap-4';
/** Tabs that are one form: their fields keep a readable width. */
const FORM_TABS: ReadonlySet<TabId> = new Set(['dados', 'saude', 'socioeconomico']);

/** A tab another screen adds to the profile, such as "Treinos" in "Minha área" (M5 spec §4.2). */
export interface ExtraTab {
  id: string;
  label: string;
  badge?: ReactNode;
  content: ReactNode;
}

function Message({ children }: { children: string }) {
  return <p role="alert">{children}</p>;
}

/**
 * One athlete's profile, for whoever the API lets read it: management and admin from "Atletas",
 * the athlete and their guardians from "Minha área" (M4-15), and a coach on an athlete they coach
 * (M5-D1, the read-only coach view). It takes the athlete id; `extraTabs` come before the
 * profile's own, which stay the default. It is a whole page: `back` leads to the list it was
 * opened from, and `fallbackTitle` names the page until the athlete is known.
 */
export function AthleteProfile({
  athleteId,
  extraTabs = [],
  back,
  fallbackTitle,
}: {
  athleteId: string;
  extraTabs?: readonly ExtraTab[];
  back?: BackLink;
  fallbackTitle: string;
}) {
  const { actor, status } = useCurrentActor();
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('aba');
  const athlete = useQuery({
    ...getApiAthletesByIdOptions({ path: { id: athleteId } }),
    enabled: actor !== null,
    retry: false,
  });

  const frame = (note: ReactNode) => (
    <Page title={fallbackTitle} back={back}>
      {note}
    </Page>
  );
  const loading = frame(
    <p role="status" className="text-sm text-muted-foreground">
      Carregando…
    </p>,
  );
  if (status === 'loading') return loading;
  if (actor === null) return frame(<Message>{NO_ACCESS}</Message>);
  if (athlete.isPending) return loading;
  if (athlete.isError) {
    const code = readApiError(athlete.error)?.code;
    if (code === 'not_found') return frame(<Message>{NOT_FOUND}</Message>);
    if (code === 'forbidden') return frame(<Message>{NO_ACCESS}</Message>);
    return frame(
      <div role="alert" className="flex flex-col items-start gap-3">
        <p>Não foi possível carregar o atleta.</p>
        <Button type="button" variant="secondary" onClick={() => void athlete.refetch()}>
          Tentar novamente
        </Button>
      </div>,
    );
  }

  if (athlete.data.view === 'coach') return <CoachProfileView profile={athlete.data} back={back} />;
  const profile = athlete.data;
  const tabs = TABS.filter((tab) => tab.visible(actor, athleteId));
  const extra = extraTabs.find((tab) => tab.id === requested);
  // An unknown or not-allowed `?aba=` falls back to the first tab this user may see.
  const current = extra ?? tabs.find((tab) => tab.id === requested) ?? tabs[0];
  const canManage = can(actor, 'athletes.manageSport', { athleteId });
  const canInvite =
    can(actor, 'athletes.invite', { athleteId }) &&
    profile.birthDate !== null &&
    !isMinorOn(profile.birthDate, todayInBrazil());

  return (
    <Page
      title={profile.fullName}
      back={back}
      media={
        can(actor, 'athletes.read', { athleteId }) && (
          <AthletePhoto
            athleteId={athleteId}
            name={profile.fullName}
            canChange={can(actor, 'athletes.updatePhoto', { athleteId })}
          />
        )
      }
      description={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-medium text-foreground">
            {formatRegistration(profile.registrationNumber)}
          </span>
          <StatusBadge status={profile.status} />
        </div>
      }
      actions={canInvite && <AthleteInvite athleteId={athleteId} />}
      toolbar={
        <TabBar
          label="Seções do perfil"
          prefix="athlete"
          tabs={[...extraTabs, ...tabs]}
          current={current?.id}
          onSelect={(id) => setSearchParams({ aba: id }, { replace: true })}
        />
      }
    >
      {extra && (
        <div
          role="tabpanel"
          id={`athlete-panel-${extra.id}`}
          aria-label={extra.label}
          className={PANEL}
        >
          {extra.content}
        </div>
      )}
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
            className={active ? cn(PANEL, FORM_TABS.has(tab.id) && formWidth) : undefined}
          >
            {tab.id === 'dados' && (
              <PageColumns>
                <PersonalDataTab profile={profile} actor={actor} />
                <div className="flex min-w-0 flex-col gap-6">
                  {can(actor, 'athleteCbat.read', { athleteId }) && (
                    <CbatSection
                      athleteId={athleteId}
                      canEdit={can(actor, 'athleteCbat.update', { athleteId })}
                    />
                  )}
                  {can(actor, 'loans.list') && (
                    <AthleteLoansSection athleteId={athleteId} athleteName={profile.fullName} />
                  )}
                </div>
              </PageColumns>
            )}
            {tab.id === 'esporte' && <SportTab profile={profile} canManage={canManage} />}
            {tab.id === 'marcas' && <MarksTab athleteId={athleteId} />}
            {tab.id === 'frequencia' && (
              <AthleteAttendance
                athleteId={athleteId}
                canSubmit={can(actor, 'attendanceJustifications.submit', { athleteId })}
              />
            )}
            {tab.id === 'saude' && (
              <HealthTab
                athleteId={athleteId}
                canEdit={can(actor, 'athleteHealth.update', { athleteId })}
              />
            )}
            {tab.id === 'socioeconomico' && (
              <SocioeconomicTab
                athleteId={athleteId}
                canEdit={can(actor, 'athleteSocioeconomic.update', { athleteId })}
              />
            )}
            {tab.id === 'responsaveis' && (
              <GuardiansTab
                athleteId={athleteId}
                canManage={can(actor, 'guardians.manage', { athleteId })}
              />
            )}
            {tab.id === 'documentos' && (
              <DocumentsTab
                athleteId={athleteId}
                canUpload={can(actor, 'documents.upload', { athleteId })}
              />
            )}
            {tab.id === 'historico' && <HistoryTab athleteId={athleteId} />}
          </div>
        );
      })}
    </Page>
  );
}

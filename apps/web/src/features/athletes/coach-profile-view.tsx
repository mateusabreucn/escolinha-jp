import type { CoachAthleteProfile } from '@escolinha/api-client';
import { athleteStatusLabels, sexLabels } from '@escolinha/shared';
import { useSearchParams } from 'react-router';
import { Page } from '@/components/ui/page';
import type { BackLink } from '@/components/ui/page-header';
import { TabBar } from '@/components/ui/tab-bar';
import { AthleteAttendance } from '@/features/attendance/athlete-attendance';
import { ATTENDANCE_TAB_LABEL } from '@/features/attendance/labels';
import { formatDay } from '@/lib/format-day';
import { maskPhone } from '@/lib/masks';
import { MARKS_TAB_LABEL } from '@/features/marks/labels';
import { MarksTab } from '@/features/marks/marks-tab';
import { AthleteAvatar } from './athlete-photo';
import { CbatSection } from './cbat-section';
import { CoachHealthTab } from './coach-health-tab';
import { Detail, Details } from './details';
import { GuardiansTab } from './guardians-tab';
import { StatusBadge } from './status-badge';

const TABS = [
  { id: 'dados', label: 'Dados' },
  { id: 'esporte', label: 'Esporte' },
  { id: 'marcas', label: MARKS_TAB_LABEL },
  { id: 'frequencia', label: ATTENDANCE_TAB_LABEL },
  { id: 'saude', label: 'Saúde' },
  { id: 'responsaveis', label: 'Responsáveis' },
] as const;

function DataTab({ profile }: { profile: CoachAthleteProfile }) {
  return (
    <Details>
      <Detail term="Nome">{profile.fullName}</Detail>
      <Detail term="Data de nascimento">{profile.birthDate && formatDay(profile.birthDate)}</Detail>
      <Detail term="Sexo">{profile.sex && sexLabels[profile.sex]}</Detail>
      <Detail term="Telefone">{profile.phone && maskPhone(profile.phone)}</Detail>
      <Detail term="Situação">{athleteStatusLabels[profile.status]}</Detail>
    </Details>
  );
}

function SportData({ profile }: { profile: CoachAthleteProfile }) {
  return (
    <Details>
      <Detail term="Categoria">{profile.category?.name ?? 'Sem categoria'}</Detail>
      <Detail term="Nível técnico">{profile.technicalLevel?.name ?? 'Sem nível'}</Detail>
      <Detail term="Modalidades">
        {profile.modalities.map((modality) => modality.name).join(', ') || 'Sem modalidade'}
      </Detail>
    </Details>
  );
}

/**
 * The profile as a coach reads it (`view: coach`, M5-D1): exactly what that view carries, plus the
 * health and guardians reads it opens, all read only, the athlete's attendance, where the coach
 * may send a justification (M6-D19), and their marks (M7-D28). It never asks for socioeconomic data, documents or history.
 * The tabs follow from the view: the panel does not know whom a coach coaches, the API does.
 */
export function CoachProfileView({
  profile,
  back,
}: {
  profile: CoachAthleteProfile;
  back?: BackLink;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('aba');
  const current = TABS.find((tab) => tab.id === requested) ?? TABS[0];

  return (
    <Page
      title={profile.fullName}
      back={back}
      media={
        <AthleteAvatar
          athleteId={profile.id}
          name={profile.fullName}
          hasPhoto={profile.hasPhoto}
          className="size-20 text-2xl md:size-16 md:text-xl"
        />
      }
      description={<StatusBadge status={profile.status} />}
      toolbar={
        <TabBar
          label="Seções do perfil"
          prefix="athlete"
          tabs={TABS}
          current={current.id}
          onSelect={(id) => setSearchParams({ aba: id }, { replace: true })}
        />
      }
    >
      <div
        role="tabpanel"
        id={`athlete-panel-${current.id}`}
        aria-label={current.label}
        className="flex flex-1 flex-col gap-4"
      >
        {current.id === 'dados' && (
          <div className="flex flex-col gap-6">
            <DataTab profile={profile} />
            {/* The API sends a coach the view without the SUS card number (M7-D30). */}
            <CbatSection athleteId={profile.id} canEdit={false} />
          </div>
        )}
        {current.id === 'esporte' && <SportData profile={profile} />}
        {current.id === 'marcas' && <MarksTab athleteId={profile.id} />}
        {/* The panel has no list of coached athletes: this view is the API saying so, and a coach
            of the athlete may send a justification (M6-D14). */}
        {current.id === 'frequencia' && <AthleteAttendance athleteId={profile.id} canSubmit />}
        {current.id === 'saude' && <CoachHealthTab athleteId={profile.id} />}
        {current.id === 'responsaveis' && <GuardiansTab athleteId={profile.id} canManage={false} />}
      </div>
    </Page>
  );
}

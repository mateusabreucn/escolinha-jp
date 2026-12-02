import type { CoachAthleteProfile } from '@escolinha/api-client';
import { athleteStatusLabels, sexLabels } from '@escolinha/shared';
import { useSearchParams } from 'react-router';
import { formatDay } from '@/lib/format-day';
import { maskPhone } from '@/lib/masks';
import { AthleteAvatar } from './athlete-photo';
import { CoachHealthTab } from './coach-health-tab';
import { Detail, Details } from './details';
import { GuardiansTab } from './guardians-tab';
import { ProfileTabBar } from './profile-tab-bar';
import { StatusBadge } from './status-badge';

const TABS = [
  { id: 'dados', label: 'Dados' },
  { id: 'esporte', label: 'Esporte' },
  { id: 'saude', label: 'Saúde' },
  { id: 'responsaveis', label: 'Responsáveis' },
] as const;

function DataTab({ profile }: { profile: CoachAthleteProfile }) {
  return (
    <Details>
      <Detail term="Nome">{profile.fullName}</Detail>
      <Detail term="Data de nascimento">{profile.birthDate && formatDay(profile.birthDate)}</Detail>
      {/* The generated type drops `nullable` from enums; the API sends null for no answer. */}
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
 * health and guardians reads it opens, all read only. It never asks for socioeconomic data,
 * documents or history. The tabs follow from the view: the panel does not know whom a coach
 * coaches, the API does.
 */
export function CoachProfileView({ profile }: { profile: CoachAthleteProfile }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('aba');
  const current = TABS.find((tab) => tab.id === requested) ?? TABS[0];

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-start gap-4">
        <AthleteAvatar
          athleteId={profile.id}
          name={profile.fullName}
          hasPhoto={profile.hasPhoto}
          className="size-20 text-2xl"
        />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <h1 className="break-words text-2xl font-semibold">{profile.fullName}</h1>
          <StatusBadge status={profile.status} />
        </div>
      </header>
      <ProfileTabBar
        tabs={TABS}
        currentId={current.id}
        onSelect={(id) => setSearchParams({ aba: id }, { replace: true })}
      />
      <div role="tabpanel" id={`athlete-panel-${current.id}`} aria-label={current.label}>
        {current.id === 'dados' && <DataTab profile={profile} />}
        {current.id === 'esporte' && <SportData profile={profile} />}
        {current.id === 'saude' && <CoachHealthTab athleteId={profile.id} />}
        {current.id === 'responsaveis' && <GuardiansTab athleteId={profile.id} canManage={false} />}
      </div>
    </div>
  );
}

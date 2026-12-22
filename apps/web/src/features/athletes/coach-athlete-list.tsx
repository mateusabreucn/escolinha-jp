import type { CoachAthleteSummary } from '@escolinha/api-client';
import { DataList, RowLink, type DataColumn } from '@/components/ui/data-list';
import { AthleteAvatar } from './athlete-photo';
import { StatusBadge } from './status-badge';

const modalityNames = (athlete: CoachAthleteSummary) =>
  athlete.modalities.map((modality) => modality.name).join(', ') || 'Sem modalidade';

const columns: DataColumn<CoachAthleteSummary>[] = [
  {
    key: 'name',
    label: 'Nome',
    width: '1.6fr',
    title: (athlete) => athlete.fullName,
    render: (athlete) => (
      <span className="flex min-w-0 items-center gap-3">
        <AthleteAvatar
          athleteId={athlete.id}
          name={athlete.fullName}
          hasPhoto={athlete.hasPhoto}
          className="size-10 shrink-0 text-sm"
        />
        <RowLink to={`/atletas/${athlete.id}`} className="min-w-0 truncate font-medium underline">
          {athlete.fullName}
        </RowLink>
      </span>
    ),
  },
  {
    key: 'category',
    label: 'Categoria',
    width: '1fr',
    render: (athlete) => athlete.category?.name ?? 'Sem categoria',
  },
  {
    key: 'level',
    label: 'Nível',
    width: '1fr',
    render: (athlete) => athlete.technicalLevel?.name ?? 'Sem nível',
  },
  {
    key: 'modalities',
    label: 'Modalidades',
    width: '1.4fr',
    render: modalityNames,
  },
  {
    key: 'status',
    label: 'Situação',
    width: '6rem',
    slot: 'badge',
    render: (athlete) => <StatusBadge status={athlete.status} />,
  },
];

/** The coach's list (`view: coach`, M5-D1): the athletes they coach, with photo and modalities. */
export function CoachAthleteList({
  athletes,
  stale,
}: {
  athletes: CoachAthleteSummary[];
  stale: boolean;
}) {
  return (
    <DataList
      label="Atletas"
      columns={columns}
      items={athletes}
      getKey={(athlete) => athlete.id}
      getLabel={(athlete) => athlete.fullName}
      stale={stale}
    />
  );
}

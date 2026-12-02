import type { CoachAthleteSummary } from '@escolinha/api-client';
import { Link } from 'react-router';
import { Card } from '@/components/ui/card';
import { AthleteAvatar } from './athlete-photo';
import { StatusBadge } from './status-badge';

const modalityNames = (athlete: CoachAthleteSummary) =>
  athlete.modalities.map((modality) => modality.name).join(', ') || 'Sem modalidade';

function ProfileLink({ athlete }: { athlete: CoachAthleteSummary }) {
  return (
    <Link
      to={`/atletas/${athlete.id}`}
      className="flex min-h-11 min-w-0 items-center break-words font-semibold text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {athlete.fullName}
    </Link>
  );
}

function Avatar({ athlete }: { athlete: CoachAthleteSummary }) {
  return (
    <AthleteAvatar
      athleteId={athlete.id}
      name={athlete.fullName}
      hasPhoto={athlete.hasPhoto}
      className="size-12 text-base"
    />
  );
}

/** The coach's list on a phone (`view: coach`, M5-D1): one card per coached athlete. */
export function CoachAthleteCards({ athletes }: { athletes: CoachAthleteSummary[] }) {
  return (
    <ul aria-label="Atletas" className="grid grid-cols-1 gap-3">
      {athletes.map((athlete) => (
        <li key={athlete.id} aria-label={athlete.fullName}>
          <Card className="flex items-start gap-3">
            <Avatar athlete={athlete} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex items-start justify-between gap-3">
                <ProfileLink athlete={athlete} />
                <StatusBadge status={athlete.status} />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                <span>{athlete.category?.name ?? 'Sem categoria'}</span>
                <span>{athlete.technicalLevel?.name ?? 'Sem nível'}</span>
              </div>
              <p className="break-words text-sm text-muted-foreground">{modalityNames(athlete)}</p>
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}

/** The coach's list on a wide screen. */
export function CoachAthleteTable({ athletes }: { athletes: CoachAthleteSummary[] }) {
  return (
    <div className="overflow-x-auto">
      <table aria-label="Atletas" className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border">
            {['Nome', 'Categoria', 'Nível', 'Modalidades', 'Situação'].map((name) => (
              <th key={name} scope="col" className="px-3 py-2 font-semibold">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {athletes.map((athlete) => (
            <tr key={athlete.id} className="border-b border-border">
              <td className="px-3 py-1">
                <div className="flex items-center gap-3">
                  <Avatar athlete={athlete} />
                  <ProfileLink athlete={athlete} />
                </div>
              </td>
              <td className="px-3 py-1">{athlete.category?.name ?? 'Sem categoria'}</td>
              <td className="px-3 py-1">{athlete.technicalLevel?.name ?? 'Sem nível'}</td>
              <td className="px-3 py-1">{modalityNames(athlete)}</td>
              <td className="px-3 py-1">
                <StatusBadge status={athlete.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

import type { CoachGuardian } from '@escolinha/api-client';
import { guardianRelationshipLabels } from '@escolinha/shared';
import { Phone } from 'lucide-react';
import { maskPhone } from '@/lib/masks';

/** Stored phones are Brazilian, digits only with the area code, so the link adds the country. */
const callHref = (digits: string) => `tel:+55${digits}`;

/** The guardians as a coach sees them (M5-D1): name, relationship and phone, to call the family. */
export function CoachGuardianList({ guardians }: { guardians: CoachGuardian[] }) {
  if (guardians.length === 0) {
    return <p className="text-muted-foreground">Nenhum responsável vinculado.</p>;
  }
  return (
    <ul aria-label="Responsáveis" className="flex flex-col gap-3">
      {guardians.map((guardian) => (
        <li
          key={guardian.personId}
          aria-label={guardian.fullName}
          className="flex flex-col gap-2 rounded-lg border border-border bg-background p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 flex-col">
            <p className="break-words font-semibold">{guardian.fullName}</p>
            <p className="text-sm text-muted-foreground">
              {guardianRelationshipLabels[guardian.relationship]}
            </p>
          </div>
          {guardian.phone ? (
            <a
              href={callHref(guardian.phone)}
              aria-label={`Ligar para ${guardian.fullName}, ${maskPhone(guardian.phone)}`}
              className="flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md border border-primary px-4 text-sm font-medium text-primary hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Phone aria-hidden className="size-4" />
              {maskPhone(guardian.phone)}
            </a>
          ) : (
            <p className="text-sm text-muted-foreground">Telefone não informado</p>
          )}
        </li>
      ))}
    </ul>
  );
}

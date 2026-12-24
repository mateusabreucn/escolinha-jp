import type { EnrollmentSummary } from '@escolinha/api-client';
import { DataList, RowLink, type DataColumn } from '@/components/ui/data-list';
import { StatusBadge } from './status-badge';
import { formatSubmittedDate } from './labels';

/** The names of `enrollment.modalityIds`, from the catalog; null while it is not loaded. */
type ModalityNames = (enrollment: EnrollmentSummary) => string[] | null;

function columnsFor(modalityNames: ModalityNames): DataColumn<EnrollmentSummary>[] {
  return [
    {
      key: 'athlete',
      label: 'Atleta',
      width: '1.6fr',
      title: (enrollment) => enrollment.athleteName,
      render: (enrollment) => (
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <RowLink
            to={`/inscricoes/${enrollment.id}`}
            className="min-w-0 break-words font-medium underline cut-cells:truncate"
          >
            {enrollment.athleteName}
          </RowLink>
          {enrollment.possibleDuplicate && (
            <span className="shrink-0 rounded-full border border-accent bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
              Possível duplicata
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'protocol',
      label: 'Protocolo',
      width: '1fr',
      slot: 'subtitle',
      render: (enrollment) => enrollment.protocol,
    },
    {
      key: 'submittedAt',
      label: 'Enviada em',
      width: '7rem',
      render: (enrollment) => formatSubmittedDate(enrollment.submittedAt),
    },
    {
      key: 'modalities',
      label: 'Modalidades',
      width: '1.4fr',
      wrap: true,
      title: (enrollment) => modalityNames(enrollment)?.join(', '),
      render: (enrollment) => {
        if (enrollment.modalityIds.length === 0) return 'Sem modalidade escolhida';
        return modalityNames(enrollment)?.join(', ') ?? '';
      },
    },
    {
      key: 'status',
      label: 'Situação',
      width: '6rem',
      slot: 'badge',
      render: (enrollment) => <StatusBadge status={enrollment.status} />,
    },
  ];
}

/** The enrollments of the queue: the whole name is the link to the detail. */
export function EnrollmentList({
  enrollments,
  modalityNames,
  stale,
}: {
  enrollments: EnrollmentSummary[];
  modalityNames: ModalityNames;
  stale: boolean;
}) {
  return (
    <DataList
      label="Inscrições"
      columns={columnsFor(modalityNames)}
      items={enrollments}
      getKey={(enrollment) => enrollment.id}
      getLabel={(enrollment) => enrollment.athleteName}
      stale={stale}
    />
  );
}

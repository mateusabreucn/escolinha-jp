import type { EventParticipantChecklistRow } from '@escolinha/api-client';
import {
  cbatWarningLabels,
  documentFolderStatusLabels,
  travelAuthorizationStatusLabels,
} from '@escolinha/shared';
import type { ReactNode } from 'react';
import { Badge } from '@/features/groups/ui-parts';

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="[overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function Documents({
  documents,
}: {
  documents: NonNullable<EventParticipantChecklistRow['checklist']>['documents'];
}) {
  if (documents.length === 0) return 'Nenhum exigido';
  const owed = documents.filter((document) => document.status !== 'approved');
  if (owed.length === 0) return 'Aprovados';
  return owed.map((document) => (
    <p key={document.documentTypeId}>
      {`${document.name}: ${documentFolderStatusLabels[document.status]}`}
    </p>
  ));
}

/**
 * Management's columns of a participant (M7-D10, D11): documents, CBAt and "Pronto" on a
 * competition, and the travel authorization on any event that asks for one.
 */
export function ChecklistFields({ row }: { row: EventParticipantChecklistRow }) {
  const { checklist, travelAuthorization: authorization } = row;
  return (
    <>
      <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
        {checklist && (
          <>
            <Item label="Documentos">
              <Documents documents={checklist.documents} />
            </Item>
            <Item label="CBAt">
              {checklist.cbatWarnings.length === 0
                ? 'Sem avisos'
                : checklist.cbatWarnings.map((warning) => (
                    <p key={warning}>{cbatWarningLabels[warning]}</p>
                  ))}
            </Item>
          </>
        )}
        <Item label="Autorização">
          {authorization.status === 'missing' && !authorization.required ? (
            'Não exigida'
          ) : (
            <span className="flex flex-wrap items-center gap-2">
              <span>{travelAuthorizationStatusLabels[authorization.status]}</span>
              {authorization.overdue && <Badge tone="danger">Atrasada</Badge>}
            </span>
          )}
        </Item>
      </dl>
      {/* Who is not going is never "Pronto", nor owes anything (M7-D10). */}
      {checklist && row.rsvp !== 'no' && (
        <p>
          {checklist.ready ? (
            <Badge tone="accent">Pronto</Badge>
          ) : (
            <Badge tone="danger">Com pendências</Badge>
          )}
        </p>
      )}
    </>
  );
}

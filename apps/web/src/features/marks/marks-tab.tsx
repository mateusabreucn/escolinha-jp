import {
  getApiAthletesByIdMarksOptions,
  getApiAthletesByIdRecordsOptions,
  type AthleteRecords,
  type MarkDiscipline,
  type RecordMark,
} from '@escolinha/api-client';
import { can, formatMark, formatSpeed } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { PageActions, PageToolbar } from '@/components/ui/page';
import { TabError, TabLoading } from '@/features/athletes/tab-states';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { HighlightsDialog } from './highlights-dialog';
import { MarkDetails } from './mark-details';
import { MarkDialog } from './mark-dialog';
import { MarkHistory } from './mark-history';

const RECORDS_ERROR = 'Não foi possível carregar os recordes.';
const MARKS_ERROR = 'Não foi possível carregar as marcas.';

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function RecordList({
  items,
}: {
  items: readonly { discipline: MarkDiscipline; record: RecordMark | null }[];
}) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {items.map(({ discipline, record }) => (
        <li
          key={discipline.id}
          className="flex min-w-0 flex-col gap-1 rounded-lg border border-border p-3"
        >
          <h3 className="break-words font-medium">{discipline.name}</h3>
          {record ? (
            <>
              <p className="text-2xl font-semibold">
                {formatMark(record.value, discipline.measurement)}
              </p>
              <MarkDetails mark={record} measurement={discipline.measurement} />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Sem marca</p>
          )}
        </li>
      ))}
    </ul>
  );
}

function SpeedCard({ speed }: { speed: AthleteRecords['speed'] }) {
  if (!speed) {
    return (
      <p className="text-sm text-muted-foreground">
        Ainda não há marcas de corrida para calcular a velocidade.
      </p>
    );
  }
  const { measurement, name } = speed.discipline;
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-primary p-4">
      <p className="text-3xl font-semibold text-primary">{formatSpeed(speed.kmh)}</p>
      <p>{`${name} em ${formatMark(speed.value, measurement)}`}</p>
      <MarkDetails mark={speed} measurement={measurement} />
    </div>
  );
}

/** The disciplines of the listed marks, by name ("100 m" before "1.000 m"). */
function disciplinesOf(marks: readonly { discipline: MarkDiscipline }[]): MarkDiscipline[] {
  const found = new Map(marks.map(({ discipline }) => [discipline.id, discipline]));
  return [...found.values()].sort((a, b) =>
    a.name.localeCompare(b.name, 'pt-BR', { numeric: true }),
  );
}

/**
 * "Marcas": one athlete's personal marks (M7-D23 to D28). It never compares athletes. The API's
 * flags decide what can be added, edited or reviewed.
 */
export function MarksTab({ athleteId }: { athleteId: string }) {
  const { actor } = useCurrentActor();
  const [onlyCompetitions, setOnlyCompetitions] = useState(false);
  const [open, setOpen] = useState<'add' | 'highlights' | null>(null);
  const origin = onlyCompetitions ? 'competition' : 'all';
  const path = { id: athleteId };
  const records = useQuery({
    ...getApiAthletesByIdRecordsOptions({ path, query: { origin } }),
    retry: false,
  });
  const marks = useQuery({
    ...getApiAthletesByIdMarksOptions({ path, query: { origin } }),
    retry: false,
  });
  const close = () => setOpen(null);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageToolbar>
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium md:min-h-control">
          <Checkbox checked={onlyCompetitions} onCheckedChange={setOnlyCompetitions} />
          Só competições
        </label>
      </PageToolbar>
      {marks.data?.canAddMark && (
        <PageActions>
          <Button type="button" onClick={() => setOpen('add')}>
            <Plus aria-hidden className="size-4" />
            Adicionar marca
          </Button>
        </PageActions>
      )}

      {records.isPending ? (
        <TabLoading />
      ) : records.isError ? (
        <TabError
          error={records.error}
          message={RECORDS_ERROR}
          onRetry={() => void records.refetch()}
        />
      ) : (
        <>
          <Section title="Velocidade mais rápida">
            <SpeedCard speed={records.data.speed} />
          </Section>
          <Section
            title="Destaques"
            action={
              can(actor, 'athleteMarks.setHighlights', { athleteId }) && (
                <Button type="button" variant="secondary" onClick={() => setOpen('highlights')}>
                  Escolher destaques
                </Button>
              )
            }
          >
            <RecordList items={records.data.highlights} />
          </Section>
          <Section title="Todos os recordes">
            {records.data.records.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum recorde ainda.</p>
            ) : (
              <RecordList items={records.data.records} />
            )}
          </Section>
        </>
      )}

      <Section title="Histórico por prova">
        {marks.isPending ? (
          <TabLoading />
        ) : marks.isError ? (
          <TabError
            error={marks.error}
            message={MARKS_ERROR}
            onRetry={() => void marks.refetch()}
          />
        ) : (
          <MarkHistory
            athleteId={athleteId}
            origin={origin}
            disciplines={disciplinesOf(marks.data.marks)}
          />
        )}
      </Section>

      {open === 'add' && <MarkDialog athleteId={athleteId} row={null} onClose={close} />}
      {open === 'highlights' && records.data && (
        <HighlightsDialog
          athleteId={athleteId}
          current={records.data.highlights.map((item) => item.discipline)}
          onClose={close}
        />
      )}
    </div>
  );
}

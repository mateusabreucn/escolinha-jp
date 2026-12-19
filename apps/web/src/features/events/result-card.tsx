import type { CompetitionResult } from '@escolinha/api-client';
import {
  attemptOutcomeLabels,
  formatMark,
  formatWind,
  medalLabels,
  qualificationLabels,
  resultStatusLabels,
  timingMethodLabels,
} from '@escolinha/shared';
import { useId, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/features/groups/ui-parts';
import { formatDay } from '@/lib/format-day';

function attemptsText(attempts: NonNullable<CompetitionResult['attempts']>): string {
  return attempts
    .map((attempt, index) => {
      if ('height' in attempt) return `${attempt.height} ${attempt.sequence}`;
      const value =
        attempt.outcome === 'mark' ? attempt.mark : attemptOutcomeLabels[attempt.outcome];
      const wind = attempt.wind ? ` (${attempt.wind})` : '';
      return `${index + 1}ª: ${value}${wind}`;
    })
    .join(' · ');
}

function Item({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? 'col-span-full min-w-0' : 'min-w-0'}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="[overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/** One athlete's row of a discipline and phase, with the data of the CBAt sheet (M7-D17). */
export function ResultCard({
  row,
  title = row.athleteName,
  showDate = false,
  onEdit,
  onRemove,
}: {
  row: CompetitionResult;
  /** The athlete, or the discipline and phase where the athlete is already named. */
  title?: string;
  /** The event lasts more than one day, so the day of the result tells something. */
  showDate?: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const nameId = useId();
  return (
    <li aria-labelledby={nameId}>
      <Card className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id={nameId} className="min-w-0 font-semibold [overflow-wrap:anywhere]">
            {title}
          </h3>
          {row.medal && (
            <Badge tone="accent">{`Medalha de ${medalLabels[row.medal].toLowerCase()}`}</Badge>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          {showDate && <Item label="Data da prova">{formatDay(row.resultDate)}</Item>}
          <Item label="Situação">{resultStatusLabels[row.status]}</Item>
          {row.markValue !== null && (
            <Item label="Marca">
              <span className="text-base font-semibold">
                {formatMark(row.markValue, row.discipline.measurement)}
              </span>
            </Item>
          )}
          {row.position !== null && <Item label="Colocação">{`${row.position}º`}</Item>}
          {row.dqRule && <Item label="Regra">{row.dqRule}</Item>}
          {row.wind !== null && <Item label="Vento">{formatWind(row.wind)}</Item>}
          {row.timing && <Item label="Cronometragem">{timingMethodLabels[row.timing]}</Item>}
          {row.heatNumber !== null && <Item label="Série">{row.heatNumber}</Item>}
          {row.lane !== null && <Item label="Raia">{row.lane}</Item>}
          {row.bib && <Item label="Número de peito">{row.bib}</Item>}
          {row.category && <Item label="Categoria">{row.category.name}</Item>}
          {row.points !== null && <Item label="Pontos">{row.points}</Item>}
          {row.qualification && (
            <Item label="Classificação" wide>
              {qualificationLabels[row.qualification]}
            </Item>
          )}
          {row.attempts && row.attempts.length > 0 && (
            <Item label="Tentativas" wide>
              {attemptsText(row.attempts)}
            </Item>
          )}
          {row.notes && (
            <Item label="Observações" wide>
              {row.notes}
            </Item>
          )}
        </dl>
        {row.enteredAs === 'family' && (
          <p className="text-xs text-muted-foreground">Informado pelo atleta ou responsável</p>
        )}
        {row.canEdit && (
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onEdit}>
              Editar
            </Button>
            <Button type="button" variant="secondary" onClick={onRemove}>
              Excluir
            </Button>
          </div>
        )}
      </Card>
    </li>
  );
}

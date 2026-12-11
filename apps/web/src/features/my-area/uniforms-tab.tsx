import type { AthleteLoan, AthleteLoansListResponse } from '@escolinha/api-client';
import { loanClosed, localDay } from '@escolinha/shared';
import type { UseQueryResult } from '@tanstack/react-query';
import { Card } from '@/components/ui/card';
import { readApiError } from '@/features/auth/api-error';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { daysSinceLent, loanProgressText, loanStatusInfo } from '@/features/inventory/labels';
import { formatDay } from '@/lib/format-day';

export const UNIFORMS_TAB_ID = 'uniformes';
export const UNIFORMS_TAB_LABEL = 'Uniformes';

const LOANS_LOAD_ERROR = 'Não foi possível carregar os uniformes emprestados.';
const LOANS_NO_ACCESS = 'Você não tem permissão para ver isto.';
const LOANS_NOT_FOUND = 'Não foi possível encontrar os uniformes deste atleta.';

/** Human-readable elapsed days in pt-BR: `hoje`, `há 1 dia`, `há 5 dias`. */
export function formatElapsedDays(lentAtIso: string, now: Date = new Date()): string {
  const days = daysSinceLent(lentAtIso, now);
  if (days === 0) return 'hoje';
  return days === 1 ? 'há 1 dia' : `há ${days} dias`;
}

function UniformLoanCard({ loan, closed }: { loan: AthleteLoan; closed: boolean }) {
  const status = loanStatusInfo(loan);
  const deliveredDay = formatDay(localDay(new Date(loan.lentAt)));
  const closedDay = loan.closedAt ? formatDay(localDay(new Date(loan.closedAt))) : null;

  return (
    <Card className="flex flex-col gap-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="min-w-0 break-words font-semibold text-foreground">{loan.itemName}</span>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      <p className="text-sm text-foreground">
        {`Tamanho: ${loan.variantLabel} · ${loanProgressText(loan)}`}
      </p>
      <p className="text-xs text-muted-foreground">
        {closed
          ? closedDay
            ? `Entregue em ${deliveredDay} · Encerrado em ${closedDay}`
            : `Entregue em ${deliveredDay}`
          : `Entregue em ${deliveredDay} · ${formatElapsedDays(loan.lentAt)}`}
      </p>
      {loan.note && <p className="break-words text-sm text-muted-foreground">{loan.note}</p>}
    </Card>
  );
}

/**
 * Read-only "Uniformes" tab in Minha área (M8-D20, §4.2).
 * Shows the athlete's open uniform loans first and closed loans below, with no actions or stock data.
 */
export function UniformsTab({
  query,
}: {
  query: UseQueryResult<AthleteLoansListResponse, unknown>;
}) {
  if (query.isPending) {
    return <LoadingNote />;
  }

  if (query.isError) {
    const code = readApiError(query.error)?.code;
    if (code === 'forbidden') {
      return (
        <p role="alert" className="text-sm font-medium text-danger">
          {LOANS_NO_ACCESS}
        </p>
      );
    }
    if (code === 'not_found') {
      return (
        <p role="alert" className="text-sm font-medium text-danger">
          {LOANS_NOT_FOUND}
        </p>
      );
    }
    return <RetryNote message={LOANS_LOAD_ERROR} onRetry={() => void query.refetch()} />;
  }

  const loans = query.data.items;
  if (loans.length === 0) {
    return <p className="text-sm text-muted-foreground">Nenhum uniforme emprestado.</p>;
  }

  const openLoans = loans.filter((loan) => !loanClosed(loan));
  const closedLoans = loans.filter((loan) => loanClosed(loan));

  return (
    <div className="flex flex-col gap-6">
      {openLoans.length > 0 && (
        <section aria-labelledby="uniforms-open-heading" className="flex flex-col gap-3">
          <h2 id="uniforms-open-heading" className="text-base font-semibold text-foreground">
            Em aberto
          </h2>
          <ul className="flex flex-col gap-3">
            {openLoans.map((loan) => (
              <li key={loan.id}>
                <UniformLoanCard loan={loan} closed={false} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {closedLoans.length > 0 && (
        <section aria-labelledby="uniforms-closed-heading" className="flex flex-col gap-3">
          <h2 id="uniforms-closed-heading" className="text-base font-semibold text-foreground">
            Encerrados
          </h2>
          <ul className="flex flex-col gap-3">
            {closedLoans.map((loan) => (
              <li key={loan.id}>
                <UniformLoanCard loan={loan} closed={true} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

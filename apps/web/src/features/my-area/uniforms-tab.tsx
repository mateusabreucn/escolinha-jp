import type { AthleteLoan, AthleteLoansListResponse } from '@escolinha/api-client';
import { loanClosed, localDay, type LoanQuantities } from '@escolinha/shared';
import type { UseQueryResult } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { readApiError } from '@/features/auth/api-error';
import { formatDay, todayInBrazil } from '@/lib/format-day';
import { cn } from '@/lib/utils';

export const UNIFORMS_TAB_ID = 'uniformes';
export const UNIFORMS_TAB_LABEL = 'Uniformes';

const LOANS_LOAD_ERROR = 'Não foi possível carregar os uniformes emprestados.';
const LOANS_NO_ACCESS = 'Você não tem permissão para ver isto.';
const LOANS_NOT_FOUND = 'Não foi possível encontrar os uniformes deste atleta.';

function dayToUtcMs(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1);
}

/** Whole calendar days elapsed since `lentAtIso` in Rio Verde (`America/Sao_Paulo`). */
function daysSinceLent(lentAtIso: string, now: Date = new Date()): number {
  const startDay = localDay(new Date(lentAtIso));
  const today = todayInBrazil(now);
  const diff = Math.round((dayToUtcMs(today) - dayToUtcMs(startDay)) / 86_400_000);
  return Math.max(0, diff);
}

/** Human-readable elapsed days in pt-BR: `hoje`, `há 1 dia`, `há 5 dias`. */
export function formatElapsedDays(lentAtIso: string, now: Date = new Date()): string {
  const days = daysSinceLent(lentAtIso, now);
  if (days === 0) return 'hoje';
  return days === 1 ? 'há 1 dia' : `há ${days} dias`;
}

/** Quantity and return/loss progress in pt-BR. */
function loanQuantitySummary(loan: LoanQuantities): string {
  const parts: string[] = [];
  if (loan.returnedQuantity > 0) {
    parts.push(`devolvidos ${loan.returnedQuantity} de ${loan.quantity}`);
  }
  if (loan.lostQuantity > 0) {
    parts.push(
      parts.length > 0
        ? `perdidos ${loan.lostQuantity}`
        : `perdidos ${loan.lostQuantity} de ${loan.quantity}`,
    );
  }
  if (parts.length > 0) return parts.join(' · ');
  return loan.quantity === 1 ? '1 un.' : `${loan.quantity} un.`;
}

function loanStatus(loan: LoanQuantities): {
  label: string;
  tone: 'accent' | 'danger' | 'neutral';
} {
  if (!loanClosed(loan)) return { label: 'Em aberto', tone: 'accent' };
  if (loan.lostQuantity === loan.quantity) return { label: 'Perdido', tone: 'danger' };
  if (loan.returnedQuantity === loan.quantity) return { label: 'Devolvido', tone: 'neutral' };
  return { label: 'Encerrado', tone: 'neutral' };
}

function StatusBadge({
  tone,
  children,
}: {
  tone: 'accent' | 'danger' | 'neutral';
  children: string;
}) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium',
        tone === 'accent' && 'border-accent bg-accent text-accent-foreground',
        tone === 'danger' && 'border-danger text-danger',
        tone === 'neutral' && 'border-border text-muted-foreground',
      )}
    >
      {children}
    </span>
  );
}

function UniformLoanCard({ loan, closed }: { loan: AthleteLoan; closed: boolean }) {
  const status = loanStatus(loan);
  const deliveredDay = formatDay(localDay(new Date(loan.lentAt)));
  const closedDay = loan.closedAt ? formatDay(localDay(new Date(loan.closedAt))) : null;

  return (
    <Card className="flex flex-col gap-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="min-w-0 break-words font-semibold text-foreground">{loan.itemName}</span>
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
      </div>
      <p className="text-sm text-foreground">
        {`Tamanho: ${loan.variantLabel} · ${loanQuantitySummary(loan)}`}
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
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    );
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
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="text-sm font-medium text-danger">{LOANS_LOAD_ERROR}</p>
        <Button type="button" variant="outline" onClick={() => void query.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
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

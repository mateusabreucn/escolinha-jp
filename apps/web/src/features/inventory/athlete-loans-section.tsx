import { getApiAthletesByIdLoansOptions, type AthleteLoan } from '@escolinha/api-client';
import { loanClosed, localDay } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { formatDay } from '@/lib/format-day';
import {
  INVENTORY_LOANS_ERROR,
  formatDaysSinceLent,
  loanProgressText,
  loanStatusInfo,
} from './labels';
import { LendDialog, MarkLostLoanDialog, ReturnLoanDialog } from './loan-dialogs';

/**
 * Staff-only "Uniformes emprestados" section on an athlete's profile (M8-D18, §4.2).
 * Shows open and closed loans with "Devolver", "Perdido", and "Emprestar" actions.
 * Must only be mounted when `can(actor, 'loans.list')` is true (never for coaches or families).
 */
export function AthleteLoansSection({
  athleteId,
  athleteName,
}: {
  athleteId: string;
  athleteName: string;
}) {
  const [lendOpen, setLendOpen] = useState(false);
  const [returningLoan, setReturningLoan] = useState<AthleteLoan | null>(null);
  const [lostLoan, setLostLoan] = useState<AthleteLoan | null>(null);

  const query = useQuery({
    ...getApiAthletesByIdLoansOptions({ path: { id: athleteId } }),
    retry: false,
  });

  const loans = query.data?.items ?? [];

  return (
    <section aria-labelledby="athlete-loans-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="athlete-loans-heading" className="text-lg font-semibold">
          Uniformes emprestados
        </h2>
        <Button type="button" onClick={() => setLendOpen(true)}>
          <Plus aria-hidden="true" className="size-4" />
          Emprestar
        </Button>
      </div>

      {query.isPending && <LoadingNote />}

      {query.isError && (
        <RetryNote message={INVENTORY_LOANS_ERROR} onRetry={() => void query.refetch()} />
      )}

      {!query.isPending && !query.isError && loans.length === 0 && (
        <p className="text-sm text-muted-foreground">Nenhum uniforme emprestado.</p>
      )}

      {!query.isPending && !query.isError && loans.length > 0 && (
        <ul className="flex flex-col gap-3">
          {loans.map((loan) => {
            const closed = loanClosed(loan);
            const statusInfo = loanStatusInfo(loan);
            return (
              <li key={loan.id}>
                <Card className="flex flex-col gap-2 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="font-semibold">
                      {`${loan.itemName} · ${loan.variantLabel}`}
                    </span>
                    <Badge tone={statusInfo.tone}>{statusInfo.label}</Badge>
                  </div>
                  <p className="text-sm">{loanProgressText(loan)}</p>
                  <p className="text-xs text-muted-foreground">
                    {`Entregue em ${formatDay(localDay(new Date(loan.lentAt)))} · ${formatDaysSinceLent(loan.lentAt)}`}
                  </p>
                  {loan.note && <p className="text-sm text-muted-foreground">{loan.note}</p>}
                  {!closed && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button type="button" onClick={() => setReturningLoan(loan)}>
                        Devolver
                      </Button>
                      <Button type="button" variant="secondary" onClick={() => setLostLoan(loan)}>
                        Perdido
                      </Button>
                    </div>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {lendOpen && (
        <LendDialog
          fixedAthlete={{ id: athleteId, fullName: athleteName }}
          onClose={() => setLendOpen(false)}
        />
      )}
      {returningLoan && (
        <ReturnLoanDialog
          loan={{ ...returningLoan, athleteName }}
          onClose={() => setReturningLoan(null)}
        />
      )}
      {lostLoan && (
        <MarkLostLoanDialog loan={{ ...lostLoan, athleteName }} onClose={() => setLostLoan(null)} />
      )}
    </section>
  );
}

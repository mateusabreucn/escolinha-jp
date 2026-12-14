import { can } from '@escolinha/shared';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { Card } from '@/components/ui/card';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { CATALOGS } from './catalogs';
import { CatalogsGate } from './catalogs-gate';

/** "Configurações": catalogs, foundation data, attendance and competition settings. */
export function SettingsPage() {
  const { actor } = useCurrentActor();
  const canReadFoundation = actor !== null && can(actor, 'settings.readFoundation');

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Configurações</h1>
      <CatalogsGate>
        <div className="flex flex-col gap-4">
          {canReadFoundation && (
            <ul aria-label="Fundação" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <li>
                <Card className="p-0">
                  <Link
                    to="/configuracoes/fundacao"
                    className="flex min-h-11 items-center justify-between gap-3 rounded-lg p-4 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="font-semibold">Dados da fundação</span>
                      <span className="text-sm text-muted-foreground">
                        Nome, endereço, telefone e e-mail exibidos no site
                      </span>
                    </span>
                    <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
                  </Link>
                </Card>
              </li>
            </ul>
          )}
          <ul aria-label="Cadastros" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {CATALOGS.map(({ slug, title, description }) => (
              <li key={slug}>
                <Card className="p-0">
                  <Link
                    to={`/configuracoes/${slug}`}
                    className="flex min-h-11 items-center justify-between gap-3 rounded-lg p-4 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="font-semibold">{title}</span>
                      <span className="text-sm text-muted-foreground">{description}</span>
                    </span>
                    <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
                  </Link>
                </Card>
              </li>
            ))}
          </ul>
          <ul aria-label="Frequência" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <li>
              <Card className="p-0">
                <Link
                  to="/configuracoes/frequencia"
                  className="flex min-h-11 items-center justify-between gap-3 rounded-lg p-4 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="font-semibold">Frequência e avisos</span>
                    <span className="text-sm text-muted-foreground">
                      Frequência mínima, dias esperados e e-mail do relatório mensal
                    </span>
                  </span>
                  <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
                </Link>
              </Card>
            </li>
          </ul>
          <ul aria-label="Competições" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <li>
              <Card className="p-0">
                <Link
                  to="/configuracoes/competicoes"
                  className="flex min-h-11 items-center justify-between gap-3 rounded-lg p-4 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="font-semibold">Competições</span>
                    <span className="text-sm text-muted-foreground">
                      Código e sigla do clube na CBAt e o modelo de autorização de viagem
                    </span>
                  </span>
                  <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
                </Link>
              </Card>
            </li>
          </ul>
        </div>
      </CatalogsGate>
    </div>
  );
}

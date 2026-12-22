import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { PageHeader } from '@/components/ui/page-header';
import { cn } from '@/lib/utils';
import { HeaderActionSlot } from './header-action';
import { InventoryGate } from './inventory-gate';
import { ItemsTab } from './items-tab';
import { INVENTORY_TITLE } from './labels';
import { LoansTab } from './loans-tab';
import { LowStockTab } from './low-stock-tab';
import { MovementsTab } from './movements-tab';

const TABS = [
  { id: 'itens', label: 'Itens' },
  { id: 'baixo', label: 'Estoque baixo' },
  { id: 'emprestimos', label: 'Empréstimos' },
  { id: 'movimentacoes', label: 'Movimentações' },
] as const;

type InventoryTabId = (typeof TABS)[number]['id'];

function InventoryContent() {
  const [params, setParams] = useSearchParams();
  const current: InventoryTabId = TABS.find((tab) => tab.id === params.get('aba'))?.id ?? 'itens';

  return (
    <>
      <div
        role="tablist"
        aria-label="Seções do estoque"
        className="flex overflow-x-auto border-b border-border"
      >
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`inventory-tab-${tab.id}`}
            aria-selected={current === tab.id}
            aria-controls={`inventory-panel-${tab.id}`}
            className={cn(
              'min-h-11 flex-1 whitespace-nowrap border-b-2 px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary sm:flex-none sm:px-4',
              current === tab.id
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
            onClick={() => setParams({ aba: tab.id }, { replace: true })}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={`inventory-panel-${current}`}
        aria-labelledby={`inventory-tab-${current}`}
      >
        {current === 'itens' && <ItemsTab />}
        {current === 'baixo' && <LowStockTab />}
        {current === 'emprestimos' && <LoansTab />}
        {current === 'movimentacoes' && <MovementsTab />}
      </div>
    </>
  );
}

/** `/estoque` — staff-only stock management screen with tabs controlled by `?aba=`. */
export function InventoryPage() {
  // The open tab puts its primary action in the header (see `HeaderAction`).
  const [actionSlot, setActionSlot] = useState<HTMLElement | null>(null);
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <PageHeader
        title={INVENTORY_TITLE}
        actions={
          <div
            ref={setActionSlot}
            className="flex w-full flex-col gap-2 empty:hidden md:w-auto md:flex-row [&>*]:w-full md:[&>*]:w-auto"
          />
        }
      />
      <HeaderActionSlot value={actionSlot}>
        <InventoryGate>
          <InventoryContent />
        </InventoryGate>
      </HeaderActionSlot>
    </div>
  );
}

import { useSearchParams } from 'react-router';
import { Page, PageToolbar } from '@/components/ui/page';
import { TabBar } from '@/components/ui/tab-bar';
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
      <PageToolbar>
        <TabBar
          label="Seções do estoque"
          prefix="inventory"
          tabs={TABS}
          current={current}
          onSelect={(aba) => setParams({ aba }, { replace: true })}
        />
      </PageToolbar>
      <div
        role="tabpanel"
        id={`inventory-panel-${current}`}
        aria-labelledby={`inventory-tab-${current}`}
        className="flex flex-1 flex-col"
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
  return (
    <Page title={INVENTORY_TITLE}>
      <InventoryGate>
        <InventoryContent />
      </InventoryGate>
    </Page>
  );
}

import type { ReactNode } from 'react';
import { useParams } from 'react-router';
import { Page } from '@/components/ui/page';
import { CategoriesScreen } from './categories-screen';
import { CatalogsGate } from './catalogs-gate';
import { CATALOGS, type CatalogSlug } from './catalogs';
import { DisciplinesScreen } from './disciplines-screen';
import { DocumentTypesScreen } from './document-types-screen';
import { InventoryCategoriesScreen } from './inventory-categories-screen';
import { BACK_TO_SETTINGS } from './labels';
import { LevelsScreen } from './levels-screen';
import { LocationsScreen } from './locations-screen';
import { ModalitiesScreen } from './modalities-screen';

const SCREENS: Record<CatalogSlug, () => ReactNode> = {
  categorias: () => <CategoriesScreen />,
  niveis: () => <LevelsScreen />,
  modalidades: () => <ModalitiesScreen />,
  provas: () => <DisciplinesScreen />,
  'tipos-de-documento': () => <DocumentTypesScreen />,
  locais: () => <LocationsScreen />,
  'categorias-de-estoque': () => <InventoryCategoriesScreen />,
};

function isSlug(value: string | undefined): value is CatalogSlug {
  return value !== undefined && Object.hasOwn(SCREENS, value);
}

/** One catalog screen at `/configuracoes/:catalog`. */
export function CatalogPage() {
  const { catalog } = useParams();

  if (!isSlug(catalog)) {
    return (
      <Page title="Cadastro não encontrado" back={BACK_TO_SETTINGS}>
        <p className="text-sm text-muted-foreground">Esse cadastro não existe.</p>
      </Page>
    );
  }
  return (
    <CatalogsGate title={CATALOGS.find(({ slug }) => slug === catalog)?.title ?? ''}>
      {SCREENS[catalog]()}
    </CatalogsGate>
  );
}

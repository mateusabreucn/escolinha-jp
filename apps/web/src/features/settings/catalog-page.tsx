import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { CategoriesScreen } from './categories-screen';
import { CatalogsGate } from './catalogs-gate';
import type { CatalogSlug } from './catalogs';
import { DisciplinesScreen } from './disciplines-screen';
import { DocumentTypesScreen } from './document-types-screen';
import { InventoryCategoriesScreen } from './inventory-categories-screen';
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

const backLink =
  'flex min-h-11 items-center gap-2 self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/** One catalog screen at `/configuracoes/:catalog`. */
export function CatalogPage() {
  const { catalog } = useParams();

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      {isSlug(catalog) ? (
        <>
          <Link to="/configuracoes" className={backLink}>
            <ArrowLeft aria-hidden="true" className="size-4" />
            Configurações
          </Link>
          <CatalogsGate>{SCREENS[catalog]()}</CatalogsGate>
        </>
      ) : (
        <>
          <h1 className="text-2xl font-semibold">Cadastro não encontrado</h1>
          <p className="text-sm text-muted-foreground">Esse cadastro não existe.</p>
          <Link to="/configuracoes" className={backLink}>
            Voltar às configurações
          </Link>
        </>
      )}
    </div>
  );
}

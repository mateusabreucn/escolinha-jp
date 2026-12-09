import {
  getApiCatalogsCategoriesOptions,
  getApiCatalogsDisciplinesProgrammeOptions,
} from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { Select } from './form-parts';
import { kindLabels, measurementLabels } from './labels';

const SEXES = [
  { value: 'female', label: 'Feminino' },
  { value: 'male', label: 'Masculino' },
] as const;

type Sex = (typeof SEXES)[number]['value'];

/**
 * "Programa CBAt" (M7-D15): which disciplines the N12 programme lists for one category and sex.
 * Read only: the programme is seeded and only suggests disciplines, it never blocks an entry.
 */
export function ProgrammeView() {
  const [categoryId, setCategoryId] = useState('');
  const [sex, setSex] = useState<Sex | ''>('');
  const categories = useQuery({ ...getApiCatalogsCategoriesOptions(), retry: false });
  const chosen = categoryId !== '' && sex !== '';
  const programme = useQuery({
    ...getApiCatalogsDisciplinesProgrammeOptions({
      query: { categoryId, sex: sex === '' ? 'female' : sex },
    }),
    enabled: chosen,
    retry: false,
  });

  let body;
  if (!chosen) {
    body = (
      <p className="text-muted-foreground">Escolha a categoria e o sexo para ver as provas.</p>
    );
  } else if (programme.isError) {
    body = (
      <RetryNote
        message="Não foi possível carregar o programa."
        onRetry={() => void programme.refetch()}
      />
    );
  } else if (programme.data === undefined) {
    body = <LoadingNote />;
  } else if (programme.data.length === 0) {
    body = (
      <p className="text-muted-foreground">Esta categoria não tem provas no programa da CBAt.</p>
    );
  } else {
    body = (
      <ul aria-label="Provas do programa" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {programme.data.map((discipline) => (
          <li key={discipline.id}>
            <Card className="flex flex-col gap-1">
              <p className="break-words font-semibold">{discipline.name}</p>
              <p className="text-sm text-muted-foreground">
                {kindLabels[discipline.kind]} · {measurementLabels[discipline.measurement]}
              </p>
            </Card>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-labelledby="programme-title" className="flex flex-col gap-3">
      <h2 id="programme-title" className="text-lg font-semibold">
        Programa CBAt
      </h2>
      <p className="text-sm text-muted-foreground">
        As provas que a CBAt prevê para cada categoria. Só consulta: o programa não muda aqui.
      </p>
      {categories.isError ? (
        <RetryNote
          message="Não foi possível carregar as categorias."
          onRetry={() => void categories.refetch()}
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="programme-category">Categoria</Label>
            <Select
              id="programme-category"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
            >
              <option value="">Escolha a categoria</option>
              {(categories.data ?? []).map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="programme-sex">Sexo</Label>
            <Select
              id="programme-sex"
              value={sex}
              onChange={(event) => setSex(event.target.value as Sex | '')}
            >
              <option value="">Escolha o sexo</option>
              {SEXES.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </div>
        </div>
      )}
      {body}
    </section>
  );
}

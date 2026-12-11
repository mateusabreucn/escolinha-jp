/** The six catalogs of "Configurações": URL slug (pt-BR), name and the one-line description. */
export const CATALOGS = [
  {
    slug: 'categorias',
    title: 'Categorias',
    description: 'Faixas de idade das categorias de atletismo.',
  },
  {
    slug: 'niveis',
    title: 'Níveis técnicos',
    description: 'Do iniciante ao alto rendimento.',
  },
  {
    slug: 'modalidades',
    title: 'Modalidades',
    description: 'Corrida, campo e suas divisões.',
  },
  {
    slug: 'provas',
    title: 'Provas',
    description: 'Provas de cada modalidade, com a forma de medir o resultado.',
  },
  {
    slug: 'tipos-de-documento',
    title: 'Tipos de documento',
    description: 'Documentos pedidos aos atletas e às famílias.',
  },
  {
    slug: 'locais',
    title: 'Locais',
    description: 'Pistas, ginásios e outros lugares de treino.',
  },
  {
    slug: 'categorias-de-estoque',
    title: 'Categorias de estoque',
    description: 'Grupos para organizar uniformes e materiais do estoque.',
  },
] as const;

export type CatalogSlug = (typeof CATALOGS)[number]['slug'];

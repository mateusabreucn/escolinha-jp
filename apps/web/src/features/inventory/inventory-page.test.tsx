import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { pick } from '@/test/select';

const CAT_UNIFORMS = '11111111-1111-4111-8111-111111111111';
const CAT_TRAINING = '22222222-2222-4222-8222-222222222222';
const ITEM_SHIRT = '33333333-3333-4333-8333-333333333333';
const ITEM_CONE = '44444444-4444-4444-8444-444444444444';
const VAR_SHIRT_M = '55555555-5555-4555-8555-555555555555';
const VAR_SHIRT_G = '66666666-6666-4666-8666-666666666666';
const VAR_CONE_U = '77777777-7777-4777-8777-777777777777';

const categories = [
  { id: CAT_UNIFORMS, name: 'Uniformes', sortOrder: 1, active: true },
  { id: CAT_TRAINING, name: 'Material de treino', sortOrder: 2, active: true },
];

const shirtItem = {
  id: ITEM_SHIRT,
  categoryId: CAT_UNIFORMS,
  categoryName: 'Uniformes',
  name: 'Camiseta oficial',
  description: 'Camiseta azul para provas',
  loanable: true,
  active: true,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  variants: [
    {
      id: VAR_SHIRT_M,
      itemId: ITEM_SHIRT,
      label: 'M',
      quantity: 2,
      minQuantity: 5,
      active: true,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: VAR_SHIRT_G,
      itemId: ITEM_SHIRT,
      label: 'G',
      quantity: 8,
      minQuantity: 4,
      active: true,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
  ],
};

const coneItem = {
  id: ITEM_CONE,
  categoryId: CAT_TRAINING,
  categoryName: 'Material de treino',
  name: 'Cone de treino',
  description: null,
  loanable: false,
  active: true,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  variants: [
    {
      id: VAR_CONE_U,
      itemId: ITEM_CONE,
      label: 'Único',
      quantity: 20,
      minQuantity: 10,
      active: true,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
  ],
};

const managementUser = { ...coachUser, id: 'user-management', roles: ['management' as const] };
const guardianUser = {
  ...coachUser,
  id: 'user-guardian',
  roles: [] as [],
  derived: { athleteIds: [], guardianOfAthleteIds: ['a'] },
};

describe('/estoque', () => {
  it.each([
    ['a coach', coachUser],
    ['a guardian', guardianUser],
  ])('shows forbidden view to %s and issues no inventory requests', async (_, user) => {
    mockSession(user);
    let requested = false;
    server.use(
      http.get('*/api/inventory/*', () => {
        requested = true;
        return HttpResponse.json([]);
      }),
    );
    renderRoutes('/estoque');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    expect(requested).toBe(false);
  });

  it('puts the open tab action in the page header', async () => {
    mockSession(managementUser);
    server.use(
      http.get('*/api/catalogs/inventory-categories', () => HttpResponse.json(categories)),
      http.get('*/api/inventory/items', () => HttpResponse.json([shirtItem])),
    );
    renderRoutes('/estoque');
    const header = await screen.findByRole('group', { name: 'Estoque' });
    expect(await within(header).findByRole('button', { name: 'Novo item' })).toBeVisible();
  });

  it('groups items by category with variants and quantities and supports filters', async () => {
    mockSession(managementUser);
    const queries: string[] = [];
    server.use(
      http.get('*/api/catalogs/inventory-categories', () => HttpResponse.json(categories)),
      http.get('*/api/inventory/items', ({ request }) => {
        const url = new URL(request.url);
        queries.push(url.search);
        const categoryId = url.searchParams.get('categoryId');
        const all = [shirtItem, coneItem];
        return HttpResponse.json(categoryId ? all.filter((i) => i.categoryId === categoryId) : all);
      }),
    );
    renderRoutes('/estoque');
    expect(await screen.findByRole('heading', { name: 'Estoque', level: 1 })).toBeVisible();
    expect(await screen.findByRole('heading', { name: 'Uniformes', level: 2 })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Material de treino', level: 2 })).toBeVisible();

    const shirtLink = screen.getByRole('link', { name: /Camiseta oficial/ });
    expect(shirtLink).toHaveAttribute('href', `/estoque/itens/${ITEM_SHIRT}`);
    expect(screen.getByText('Só empréstimo')).toBeVisible();

    await pick(userEvent, screen.getByLabelText('Categoria'), CAT_UNIFORMS);
    await waitFor(() =>
      expect(queries.some((q) => q.includes(`categoryId=${CAT_UNIFORMS}`))).toBe(true),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Material de treino', level: 2 }),
      ).not.toBeInTheDocument(),
    );

    expect(queries[0]).toContain('active=true');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Só ativos' }));
    await waitFor(() => expect(queries.some((q) => q.includes('active=all'))).toBe(true));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Só ativos' }));
    await waitFor(() => expect(queries[queries.length - 1]).toContain('active=true'));
  });

  it('creates a new item with variants from the "Novo item" dialog', async () => {
    mockSession(adminUser);
    let postedBody: unknown = null;
    server.use(
      http.get('*/api/catalogs/inventory-categories', () => HttpResponse.json(categories)),
      http.get('*/api/inventory/items', () => HttpResponse.json([shirtItem])),
      http.post('*/api/inventory/items', async ({ request }) => {
        postedBody = await request.json();
        return HttpResponse.json(coneItem, { status: 201 });
      }),
    );
    renderRoutes('/estoque');
    await screen.findByRole('link', { name: /Camiseta oficial/ });
    await userEvent.click(screen.getByRole('button', { name: 'Novo item' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo item' });
    await pick(userEvent, within(dialog).getByLabelText('Categoria'), CAT_UNIFORMS);
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Short oficial');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Só empréstimo' }));
    await userEvent.type(within(dialog).getByLabelText('Tamanho / variação 1'), 'P');
    await userEvent.clear(within(dialog).getByLabelText('Quantidade inicial 1'));
    await userEvent.type(within(dialog).getByLabelText('Quantidade inicial 1'), '10');
    await userEvent.clear(within(dialog).getByLabelText('Quantidade mínima 1'));
    await userEvent.type(within(dialog).getByLabelText('Quantidade mínima 1'), '3');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(postedBody).not.toBeNull());
    expect(postedBody).toEqual({
      categoryId: CAT_UNIFORMS,
      name: 'Short oficial',
      loanable: true,
      variants: [{ label: 'P', quantity: 10, minQuantity: 3 }],
    });
  });

  it('shows low-stock variants with deficit on ?aba=baixo', async () => {
    mockSession(managementUser);
    server.use(
      http.get('*/api/inventory/low-stock', () =>
        HttpResponse.json({
          count: 1,
          items: [
            {
              variantId: VAR_SHIRT_M,
              itemId: ITEM_SHIRT,
              itemName: 'Camiseta oficial',
              categoryId: CAT_UNIFORMS,
              categoryName: 'Uniformes',
              loanable: true,
              variantLabel: 'M',
              quantity: 2,
              minQuantity: 5,
              deficit: 3,
            },
          ],
        }),
      ),
    );
    renderRoutes('/estoque?aba=baixo');
    expect(await screen.findByRole('tab', { name: 'Estoque baixo', selected: true })).toBeVisible();
    const link = await screen.findByRole('link', { name: /Camiseta oficial/ });
    expect(link).toHaveAttribute('href', `/estoque/itens/${ITEM_SHIRT}`);
    expect(screen.getByText(/Faltam 3/)).toBeVisible();
  });

  it('shows movements ledger on ?aba=movimentacoes with filters and cursor pagination', async () => {
    mockSession(managementUser);
    const seenUrls: string[] = [];
    server.use(
      http.get('*/api/inventory/items', () => HttpResponse.json([shirtItem, coneItem])),
      http.get('*/api/inventory/movements', ({ request }) => {
        const url = new URL(request.url);
        seenUrls.push(url.search);
        if (url.searchParams.get('cursor') === 'cursor-2') {
          return HttpResponse.json({
            items: [
              {
                id: '88888888-8888-4888-8888-888888888882',
                variantId: VAR_CONE_U,
                variantLabel: 'Único',
                itemId: ITEM_CONE,
                itemName: 'Cone de treino',
                kind: 'out',
                reason: 'used',
                delta: -2,
                quantityAfter: 18,
                note: 'Treino de terça',
                loanId: null,
                createdBy: { userId: 'u1', name: 'Ana Gestão' },
                createdAt: '2026-12-09T14:00:00.000Z',
              },
            ],
            nextCursor: null,
          });
        }
        return HttpResponse.json({
          items: [
            {
              id: '88888888-8888-4888-8888-888888888881',
              variantId: VAR_SHIRT_M,
              variantLabel: 'M',
              itemId: ITEM_SHIRT,
              itemName: 'Camiseta oficial',
              kind: 'in',
              reason: 'purchase',
              delta: 5,
              quantityAfter: 7,
              note: null,
              loanId: null,
              createdBy: { userId: 'u1', name: 'Ana Gestão' },
              createdAt: '2026-12-10T14:00:00.000Z',
            },
          ],
          nextCursor: 'cursor-2',
        });
      }),
    );
    renderRoutes('/estoque?aba=movimentacoes');
    expect(await screen.findByRole('tab', { name: 'Movimentações', selected: true })).toBeVisible();
    expect(await screen.findByText('Compra')).toBeVisible();
    expect(screen.getByText('+5')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('Treino de terça')).toBeVisible();
    expect(screen.getByText('-2')).toBeVisible();

    await pick(userEvent, screen.getByLabelText('Tipo'), 'out');
    await waitFor(() => expect(seenUrls.some((s) => s.includes('kind=out'))).toBe(true));
  });

  it('shows empty and error states on items tab', async () => {
    mockSession(managementUser);
    server.use(
      http.get('*/api/catalogs/inventory-categories', () => HttpResponse.json(categories)),
      http.get('*/api/inventory/items', () =>
        HttpResponse.json(errorBody('internal_error', 'fail'), { status: 500 }),
      ),
    );
    renderRoutes('/estoque');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os itens do estoque.',
    );
    server.use(http.get('*/api/inventory/items', () => HttpResponse.json([])));
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Nenhum item cadastrado.')).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Novo item' })).toHaveLength(2);
  });

  it('says nothing matches the filters on the items tab and "Limpar filtros" resets them', async () => {
    mockSession(managementUser);
    server.use(
      http.get('*/api/catalogs/inventory-categories', () => HttpResponse.json(categories)),
      http.get('*/api/inventory/items', () => HttpResponse.json([])),
    );
    const user = userEvent.setup();
    renderRoutes('/estoque');
    expect(await screen.findByText('Nenhum item cadastrado.')).toBeVisible();
    await user.click(screen.getByRole('checkbox', { name: 'Só ativos' }));
    expect(await screen.findByText('Nenhum resultado para os filtros aplicados.')).toBeVisible();

    // The filter bar also has "Limpar filtros": both run the same reset.
    const clear = screen.getAllByRole('button', { name: 'Limpar filtros' });
    await user.click(clear[clear.length - 1]!);
    expect(screen.getByRole('checkbox', { name: 'Só ativos' })).toBeChecked();
    expect(await screen.findByText('Nenhum item cadastrado.')).toBeVisible();
  });

  it('shows pt-BR validation messages in "Novo item" when name or variant label is empty', async () => {
    mockSession(adminUser);
    server.use(
      http.get('*/api/catalogs/inventory-categories', () => HttpResponse.json(categories)),
      http.get('*/api/inventory/items', () => HttpResponse.json([shirtItem])),
    );
    renderRoutes('/estoque');
    await screen.findByRole('link', { name: /Camiseta oficial/ });
    await userEvent.click(screen.getByRole('button', { name: 'Novo item' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo item' });

    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Informe o nome do item.');

    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Short oficial');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Informe o tamanho ou variação.');
  });

  it('shows specific pt-BR error when creating an item returns 409 duplicate_item_name', async () => {
    mockSession(adminUser);
    server.use(
      http.get('*/api/catalogs/inventory-categories', () => HttpResponse.json(categories)),
      http.get('*/api/inventory/items', () => HttpResponse.json([shirtItem])),
      http.post('*/api/inventory/items', () =>
        HttpResponse.json(errorBody('duplicate_item_name', 'duplicate'), { status: 409 }),
      ),
    );
    renderRoutes('/estoque');
    await screen.findByRole('link', { name: /Camiseta oficial/ });
    await userEvent.click(screen.getByRole('button', { name: 'Novo item' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo item' });
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Camiseta oficial');
    await userEvent.type(within(dialog).getByLabelText('Tamanho / variação 1'), 'M');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Já existe um item ativo com este nome nesta categoria.',
    );
  });
});

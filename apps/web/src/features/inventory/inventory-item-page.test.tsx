import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

const CAT_UNIFORMS = '11111111-1111-4111-8111-111111111111';
const CAT_TRAINING = '22222222-2222-4222-8222-222222222222';
const ITEM_SHIRT = '33333333-3333-4333-8333-333333333333';
const ITEM_CONE = '44444444-4444-4444-8444-444444444444';
const VAR_SHIRT_M = '55555555-5555-4555-8555-555555555555';
const VAR_CONE_U = '77777777-7777-4777-8777-777777777777';

const categories = [
  { id: CAT_UNIFORMS, name: 'Uniformes', sortOrder: 1, active: true },
  { id: CAT_TRAINING, name: 'Material de treino', sortOrder: 2, active: true },
];

const loanableItem = {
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
  ],
};

const nonLoanableItem = {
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
      quantity: 10,
      minQuantity: 4,
      active: true,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
  ],
};

function mockItemScreen(item: { id: string; description: string | null } = loanableItem) {
  server.use(
    http.get('*/api/catalogs/inventory-categories', () => HttpResponse.json(categories)),
    http.get(`*/api/inventory/items/${item.id}`, () => HttpResponse.json(item)),
    http.get('*/api/inventory/movements', () => HttpResponse.json({ items: [], nextCursor: null })),
  );
}

describe('/estoque/itens/:id', () => {
  it('shows forbidden view to a coach and issues no item request', async () => {
    mockSession(coachUser);
    let requested = false;
    server.use(
      http.get(`*/api/inventory/items/${ITEM_SHIRT}`, () => {
        requested = true;
        return HttpResponse.json(loanableItem);
      }),
    );
    renderRoutes(`/estoque/itens/${ITEM_SHIRT}`);
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    expect(requested).toBe(false);
  });

  it('lists item info, variants with quantity and minimum, and low-stock badge', async () => {
    mockSession(adminUser);
    mockItemScreen(loanableItem);
    renderRoutes(`/estoque/itens/${ITEM_SHIRT}`);
    expect(
      await screen.findByRole('heading', { name: 'Camiseta oficial', level: 1 }),
    ).toBeVisible();
    expect(screen.getByText('Só empréstimo')).toBeVisible();
    expect(screen.getByText('M')).toBeVisible();
    expect(screen.getByText(/Mínimo: 5/)).toBeVisible();
    expect(screen.getByText('Estoque baixo')).toBeVisible();
  });

  it('shows pt-BR feedback when deleting an item with movements (409 has_movements)', async () => {
    mockSession(adminUser);
    mockItemScreen(loanableItem);
    server.use(
      http.delete(`*/api/inventory/items/${ITEM_SHIRT}`, () =>
        HttpResponse.json(errorBody('has_movements', 'has movements'), { status: 409 }),
      ),
    );
    renderRoutes(`/estoque/itens/${ITEM_SHIRT}`);
    await screen.findByRole('heading', { name: 'Camiseta oficial', level: 1 });
    await userEvent.click(screen.getByRole('button', { name: 'Excluir item' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Excluir Camiseta oficial?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Não é possível excluir porque já existem movimentações registradas.',
    );
  });

  it('adds a variant and edits an existing variant minimum', async () => {
    mockSession(adminUser);
    mockItemScreen(loanableItem);
    let addBody: unknown = null;
    let patchBody: unknown = null;
    server.use(
      http.post(`*/api/inventory/items/${ITEM_SHIRT}/variants`, async ({ request }) => {
        addBody = await request.json();
        return HttpResponse.json(
          { ...loanableItem.variants[0], id: '99999999-9999-4999-8999-999999999999', label: 'G' },
          { status: 201 },
        );
      }),
      http.patch(`*/api/inventory/variants/${VAR_SHIRT_M}`, async ({ request }) => {
        patchBody = await request.json();
        return HttpResponse.json({ ...loanableItem.variants[0], minQuantity: 8 });
      }),
    );
    renderRoutes(`/estoque/itens/${ITEM_SHIRT}`);
    await screen.findByRole('heading', { name: 'Camiseta oficial', level: 1 });

    await userEvent.click(screen.getByRole('button', { name: 'Nova variação' }));
    const addDialog = await screen.findByRole('dialog', { name: 'Nova variação' });
    await userEvent.type(within(addDialog).getByLabelText('Tamanho / variação'), 'G');
    await userEvent.clear(within(addDialog).getByLabelText('Quantidade inicial'));
    await userEvent.type(within(addDialog).getByLabelText('Quantidade inicial'), '4');
    await userEvent.clear(within(addDialog).getByLabelText('Quantidade mínima'));
    await userEvent.type(within(addDialog).getByLabelText('Quantidade mínima'), '2');
    await userEvent.click(within(addDialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(addBody).toEqual({ label: 'G', quantity: 4, minQuantity: 2 }));

    await userEvent.click(screen.getByRole('button', { name: 'Editar variação M' }));
    const editDialog = await screen.findByRole('dialog', { name: 'Editar variação' });
    const minInput = within(editDialog).getByLabelText('Quantidade mínima');
    await userEvent.clear(minInput);
    await userEvent.type(minInput, '8');
    await userEvent.click(within(editDialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(patchBody).toEqual({ minQuantity: 8 }));
  });

  describe('movement dialog', () => {
    it('filters reasons by kind and loanable flag (never delivery/loan_return, no used on loanable)', async () => {
      mockSession(adminUser);
      mockItemScreen(loanableItem);
      renderRoutes(`/estoque/itens/${ITEM_SHIRT}`);
      await screen.findByRole('heading', { name: 'Camiseta oficial', level: 1 });
      await userEvent.click(screen.getByRole('button', { name: 'Registrar movimentação de M' }));
      const dialog = await screen.findByRole('dialog', { name: 'Registrar movimentação' });

      const kindSelect = within(dialog).getByLabelText('Tipo');
      const kindOptions = within(kindSelect)
        .getAllByRole('option')
        .map((o) => o.textContent);
      expect(kindOptions).toEqual(['Entrada', 'Saída', 'Ajuste']);

      await userEvent.selectOptions(kindSelect, 'out');
      const reasonSelect = within(dialog).getByLabelText('Motivo');
      const loanableOutReasons = within(reasonSelect)
        .getAllByRole('option')
        .map((o) => o.textContent);
      expect(loanableOutReasons).toEqual(['Danificado', 'Perda', 'Outro']);
      expect(loanableOutReasons).not.toContain('Uso');
      expect(loanableOutReasons).not.toContain('Entrega de empréstimo');
    });

    it('offers "Uso" on out movements for non-loanable items', async () => {
      mockSession(adminUser);
      mockItemScreen(nonLoanableItem);
      renderRoutes(`/estoque/itens/${ITEM_CONE}`);
      await screen.findByRole('heading', { name: 'Cone de treino', level: 1 });
      await userEvent.click(
        screen.getByRole('button', { name: 'Registrar movimentação de Único' }),
      );
      const dialog = await screen.findByRole('dialog', { name: 'Registrar movimentação' });
      await userEvent.selectOptions(within(dialog).getByLabelText('Tipo'), 'out');
      const reasonOptions = within(within(dialog).getByLabelText('Motivo'))
        .getAllByRole('option')
        .map((o) => o.textContent);
      expect(reasonOptions).toEqual(['Uso', 'Danificado', 'Perda', 'Outro']);
    });

    it('blocks correction without a note on the client', async () => {
      mockSession(adminUser);
      mockItemScreen(loanableItem);
      let posted = false;
      server.use(
        http.post(`*/api/inventory/variants/${VAR_SHIRT_M}/movements`, () => {
          posted = true;
          return HttpResponse.json({}, { status: 201 });
        }),
      );
      renderRoutes(`/estoque/itens/${ITEM_SHIRT}`);
      await screen.findByRole('heading', { name: 'Camiseta oficial', level: 1 });
      await userEvent.click(screen.getByRole('button', { name: 'Registrar movimentação de M' }));
      const dialog = await screen.findByRole('dialog', { name: 'Registrar movimentação' });
      await userEvent.selectOptions(within(dialog).getByLabelText('Tipo'), 'adjustment');
      await userEvent.type(within(dialog).getByLabelText('Quantidade'), '-1');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Registrar' }));

      const noteInput = within(dialog).getByLabelText('Observação');
      expect(noteInput).toHaveAccessibleDescription(
        'Informe uma observação para registrar a correção de estoque.',
      );
      expect(posted).toBe(false);
    });

    it('shows insufficient_stock pt-BR error directly under the quantity field', async () => {
      mockSession(adminUser);
      mockItemScreen(loanableItem);
      server.use(
        http.post(`*/api/inventory/variants/${VAR_SHIRT_M}/movements`, () =>
          HttpResponse.json(errorBody('insufficient_stock', 'insufficient'), { status: 409 }),
        ),
      );
      renderRoutes(`/estoque/itens/${ITEM_SHIRT}`);
      await screen.findByRole('heading', { name: 'Camiseta oficial', level: 1 });
      await userEvent.click(screen.getByRole('button', { name: 'Registrar movimentação de M' }));
      const dialog = await screen.findByRole('dialog', { name: 'Registrar movimentação' });
      await userEvent.selectOptions(within(dialog).getByLabelText('Tipo'), 'out');
      await userEvent.type(within(dialog).getByLabelText('Quantidade'), '50');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Registrar' }));

      const quantityInput = within(dialog).getByLabelText('Quantidade');
      await waitFor(() =>
        expect(quantityInput).toHaveAccessibleDescription(
          'Estoque insuficiente para esta quantidade.',
        ),
      );
    });

    it('shows pt-BR validation message under quantity when submitted empty', async () => {
      mockSession(adminUser);
      mockItemScreen(loanableItem);
      renderRoutes(`/estoque/itens/${ITEM_SHIRT}`);
      await screen.findByRole('heading', { name: 'Camiseta oficial', level: 1 });
      await userEvent.click(screen.getByRole('button', { name: 'Registrar movimentação de M' }));
      const dialog = await screen.findByRole('dialog', { name: 'Registrar movimentação' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Registrar' }));

      const quantityInput = within(dialog).getByLabelText('Quantidade');
      expect(quantityInput).toHaveAccessibleDescription('Informe uma quantidade válida.');
    });

    it('refreshes the displayed variant quantity after recording a movement', async () => {
      mockSession(adminUser);
      let currentQty = 2;
      server.use(
        http.get('*/api/catalogs/inventory-categories', () => HttpResponse.json(categories)),
        http.get(`*/api/inventory/items/${ITEM_SHIRT}`, () =>
          HttpResponse.json({
            ...loanableItem,
            variants: [{ ...loanableItem.variants[0], quantity: currentQty }],
          }),
        ),
        http.get('*/api/inventory/movements', () =>
          HttpResponse.json({ items: [], nextCursor: null }),
        ),
        http.post(`*/api/inventory/variants/${VAR_SHIRT_M}/movements`, () => {
          currentQty = 7;
          return HttpResponse.json({ id: 'm1' }, { status: 201 });
        }),
      );
      renderRoutes(`/estoque/itens/${ITEM_SHIRT}`);
      expect(await screen.findByText(/Quantidade: 2/)).toBeVisible();
      await userEvent.click(screen.getByRole('button', { name: 'Registrar movimentação de M' }));
      const dialog = await screen.findByRole('dialog', { name: 'Registrar movimentação' });
      await userEvent.type(within(dialog).getByLabelText('Quantidade'), '5');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Registrar' }));

      expect(await screen.findByText(/Quantidade: 7/)).toBeVisible();
    });
  });

  it('edits an item (name and loanable) and sends the expected PATCH payload', async () => {
    mockSession(adminUser);
    mockItemScreen(loanableItem);
    let patchBody: unknown = null;
    server.use(
      http.patch(`*/api/inventory/items/${ITEM_SHIRT}`, async ({ request }) => {
        patchBody = await request.json();
        return HttpResponse.json({
          ...loanableItem,
          name: 'Camiseta de treino',
          loanable: false,
        });
      }),
    );
    renderRoutes(`/estoque/itens/${ITEM_SHIRT}`);
    await screen.findByRole('heading', { name: 'Camiseta oficial', level: 1 });
    await userEvent.click(screen.getByRole('button', { name: 'Editar item' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar item' });
    const nameInput = within(dialog).getByLabelText('Nome');
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Camiseta de treino');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Só empréstimo' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(patchBody).toEqual({ name: 'Camiseta de treino', loanable: false }));
  });

  it('deactivates and reactivates an item', async () => {
    mockSession(adminUser);
    let active = true;
    let deactivated = false;
    let reactivated = false;
    server.use(
      http.get('*/api/catalogs/inventory-categories', () => HttpResponse.json(categories)),
      http.get(`*/api/inventory/items/${ITEM_SHIRT}`, () =>
        HttpResponse.json({ ...loanableItem, active }),
      ),
      http.get('*/api/inventory/movements', () =>
        HttpResponse.json({ items: [], nextCursor: null }),
      ),
      http.post(`*/api/inventory/items/${ITEM_SHIRT}/deactivate`, () => {
        deactivated = true;
        active = false;
        return HttpResponse.json({ ...loanableItem, active: false });
      }),
      http.post(`*/api/inventory/items/${ITEM_SHIRT}/reactivate`, () => {
        reactivated = true;
        active = true;
        return HttpResponse.json({ ...loanableItem, active: true });
      }),
    );
    renderRoutes(`/estoque/itens/${ITEM_SHIRT}`);
    await screen.findByRole('heading', { name: 'Camiseta oficial', level: 1 });

    await userEvent.click(screen.getByRole('button', { name: 'Desativar item' }));
    const deactivateDialog = await screen.findByRole('alertdialog', {
      name: 'Desativar Camiseta oficial?',
    });
    await userEvent.click(within(deactivateDialog).getByRole('button', { name: 'Desativar' }));
    await waitFor(() => expect(deactivated).toBe(true));

    await userEvent.click(await screen.findByRole('button', { name: 'Reativar item' }));
    const reactivateDialog = await screen.findByRole('alertdialog', {
      name: 'Reativar Camiseta oficial?',
    });
    await userEvent.click(within(reactivateDialog).getByRole('button', { name: 'Reativar' }));
    await waitFor(() => expect(reactivated).toBe(true));
  });

  it('deactivates and reactivates a variant', async () => {
    mockSession(adminUser);
    let variantActive = true;
    let deactivated = false;
    let reactivated = false;
    server.use(
      http.get('*/api/catalogs/inventory-categories', () => HttpResponse.json(categories)),
      http.get(`*/api/inventory/items/${ITEM_SHIRT}`, () =>
        HttpResponse.json({
          ...loanableItem,
          variants: [{ ...loanableItem.variants[0], active: variantActive }],
        }),
      ),
      http.get('*/api/inventory/movements', () =>
        HttpResponse.json({ items: [], nextCursor: null }),
      ),
      http.post(`*/api/inventory/variants/${VAR_SHIRT_M}/deactivate`, () => {
        deactivated = true;
        variantActive = false;
        return HttpResponse.json({ ...loanableItem.variants[0], active: false });
      }),
      http.post(`*/api/inventory/variants/${VAR_SHIRT_M}/reactivate`, () => {
        reactivated = true;
        variantActive = true;
        return HttpResponse.json({ ...loanableItem.variants[0], active: true });
      }),
    );
    renderRoutes(`/estoque/itens/${ITEM_SHIRT}`);
    await screen.findByRole('heading', { name: 'Camiseta oficial', level: 1 });

    await userEvent.click(screen.getByRole('button', { name: 'Desativar variação M' }));
    const deactivateDialog = await screen.findByRole('alertdialog', {
      name: 'Desativar variação M?',
    });
    await userEvent.click(within(deactivateDialog).getByRole('button', { name: 'Desativar' }));
    await waitFor(() => expect(deactivated).toBe(true));

    await userEvent.click(await screen.findByRole('button', { name: 'Reativar variação M' }));
    const reactivateDialog = await screen.findByRole('alertdialog', {
      name: 'Reativar variação M?',
    });
    await userEvent.click(within(reactivateDialog).getByRole('button', { name: 'Reativar' }));
    await waitFor(() => expect(reactivated).toBe(true));
  });

  it('shows pt-BR validation message when adding a variant with empty label and specific API errors for duplicate/limit', async () => {
    mockSession(adminUser);
    mockItemScreen(loanableItem);
    renderRoutes(`/estoque/itens/${ITEM_SHIRT}`);
    await screen.findByRole('heading', { name: 'Camiseta oficial', level: 1 });

    await userEvent.click(screen.getByRole('button', { name: 'Nova variação' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova variação' });

    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Informe o tamanho ou variação.');

    server.use(
      http.post(`*/api/inventory/items/${ITEM_SHIRT}/variants`, () =>
        HttpResponse.json(errorBody('duplicate_variant_label', 'duplicate'), { status: 409 }),
      ),
    );
    await userEvent.type(within(dialog).getByLabelText('Tamanho / variação'), 'M');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Já existe uma variação com este rótulo neste item.',
    );

    server.use(
      http.post(`*/api/inventory/items/${ITEM_SHIRT}/variants`, () =>
        HttpResponse.json(errorBody('too_many_variants', 'too many'), { status: 400 }),
      ),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Este item já atingiu o limite máximo de variações.',
    );
  });
});

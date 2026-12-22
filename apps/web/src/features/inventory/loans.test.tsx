import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { inList, pick } from '@/test/select';

const CAT_UNIFORMS = '11111111-1111-4111-8111-111111111111';
const CAT_TRAINING = '22222222-2222-4222-8222-222222222222';
const ITEM_SHIRT = '33333333-3333-4333-8333-333333333333';
const ITEM_CONE = '44444444-4444-4444-8444-444444444444';
const ITEM_INACTIVE = '44444444-4444-4444-8444-444444444445';
const VAR_SHIRT_M = '55555555-5555-4555-8555-555555555555';
const VAR_SHIRT_G = '66666666-6666-4666-8666-666666666666';
const VAR_SHIRT_P_INACTIVE = '66666666-6666-4666-8666-666666666667';
const VAR_CONE_U = '77777777-7777-4777-8777-777777777777';
const VAR_INACTIVE_U = '77777777-7777-4777-8777-777777777778';
const ATHLETE_MARIA = '88888888-8888-4888-8888-888888888881';
const ATHLETE_JOAO = '88888888-8888-4888-8888-888888888882';
const ATHLETE_ZULEICA = '88888888-8888-4888-8888-888888888883';
const LOAN_1 = '99999999-9999-4999-8999-999999999991';
const LOAN_2 = '99999999-9999-4999-8999-999999999992';

const managementUser = { ...coachUser, id: 'user-management', roles: ['management' as const] };

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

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
      quantity: 5,
      minQuantity: 2,
      active: true,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: VAR_SHIRT_G,
      itemId: ITEM_SHIRT,
      label: 'G',
      quantity: 3,
      minQuantity: 2,
      active: true,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: VAR_SHIRT_P_INACTIVE,
      itemId: ITEM_SHIRT,
      label: 'P antiga',
      quantity: 1,
      minQuantity: 0,
      active: false,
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
      minQuantity: 5,
      active: true,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
  ],
};

const inactiveLoanableItem = {
  id: ITEM_INACTIVE,
  categoryId: CAT_UNIFORMS,
  categoryName: 'Uniformes',
  name: 'Short antigo',
  description: null,
  loanable: true,
  active: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  variants: [
    {
      id: VAR_INACTIVE_U,
      itemId: ITEM_INACTIVE,
      label: 'M',
      quantity: 4,
      minQuantity: 0,
      active: true,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
  ],
};

function makeLoan(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: LOAN_1,
    athleteId: ATHLETE_MARIA,
    athleteName: 'Maria Souza',
    athleteInactive: false,
    itemId: ITEM_SHIRT,
    itemName: 'Camiseta oficial',
    variantId: VAR_SHIRT_M,
    variantLabel: 'M',
    quantity: 3,
    returnedQuantity: 0,
    lostQuantity: 0,
    outstandingQuantity: 3,
    note: null,
    lentBy: { userId: 'user-management', name: 'Mara Gestora' },
    lentAt: daysAgoIso(5),
    closedAt: null,
    createdAt: daysAgoIso(5),
    ...overrides,
  };
}

function mockBaseLoanDeps(loans = [makeLoan()]) {
  server.use(
    http.get('*/api/inventory/items', () =>
      HttpResponse.json([shirtItem, coneItem, inactiveLoanableItem]),
    ),
    http.get('*/api/athletes/picker', () =>
      HttpResponse.json({
        page: 1,
        pageSize: 100,
        total: 2,
        athletes: [
          {
            id: ATHLETE_MARIA,
            fullName: 'Maria Souza',
            category: null,
            technicalLevel: null,
            modalities: [],
          },
          {
            id: ATHLETE_JOAO,
            fullName: 'João Silva',
            category: null,
            technicalLevel: null,
            modalities: [],
          },
        ],
      }),
    ),
    http.get('*/api/athletes', () =>
      HttpResponse.json({
        view: 'full',
        page: 1,
        pageSize: 100,
        total: 2,
        athletes: [
          {
            id: ATHLETE_MARIA,
            registrationNumber: 1,
            fullName: 'Maria Souza',
            birthDate: '2012-05-10',
            status: 'active',
            category: null,
            technicalLevel: null,
            modalities: [],
          },
          {
            id: ATHLETE_JOAO,
            registrationNumber: 2,
            fullName: 'João Silva',
            birthDate: '2011-03-20',
            status: 'inactive',
            category: null,
            technicalLevel: null,
            modalities: [],
          },
        ],
      }),
    ),
    http.get('*/api/loans', () => HttpResponse.json({ items: loans, nextCursor: null })),
  );
}

describe('/estoque?aba=emprestimos', () => {
  it('lists open loans with inactive athlete badge, partial return count, days since delivery, and pagination', async () => {
    mockSession(managementUser);
    mockBaseLoanDeps();
    const cursors: (string | null)[] = [];
    server.use(
      http.get('*/api/loans', ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        cursors.push(cursor);
        if (cursor === null) {
          return HttpResponse.json({
            nextCursor: 'cursor-2',
            items: [
              makeLoan({
                id: LOAN_1,
                athleteId: ATHLETE_JOAO,
                athleteName: 'João Silva',
                athleteInactive: true,
                quantity: 3,
                returnedQuantity: 1,
                outstandingQuantity: 2,
                lentAt: daysAgoIso(5),
              }),
            ],
          });
        }
        return HttpResponse.json({
          nextCursor: null,
          items: [
            makeLoan({
              id: LOAN_2,
              athleteId: ATHLETE_MARIA,
              athleteName: 'Maria Souza',
              athleteInactive: false,
              variantId: VAR_SHIRT_G,
              variantLabel: 'G',
              quantity: 1,
              returnedQuantity: 0,
              outstandingQuantity: 1,
              lentAt: daysAgoIso(1),
            }),
          ],
        });
      }),
    );

    const user = userEvent.setup();
    renderRoutes('/estoque?aba=emprestimos');

    expect(await screen.findByRole('link', { name: 'João Silva' })).toBeVisible();
    expect(screen.getByText('Atleta inativo')).toBeVisible();
    expect(screen.getByText(/devolvidos 1 de 3/i)).toBeVisible();
    expect(screen.getByText(/Há 5 dias/i)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByRole('link', { name: 'Maria Souza' })).toBeVisible();
    expect(screen.getByText(/Há 1 dia\b/i)).toBeVisible();
    expect(cursors).toEqual([null, 'cursor-2']);
  });

  it('filters loans by status (open vs all), athlete, and item', async () => {
    mockSession(managementUser);
    mockBaseLoanDeps();
    const queries: string[] = [];
    server.use(
      http.get('*/api/loans', ({ request }) => {
        queries.push(new URL(request.url).search);
        return HttpResponse.json({ items: [makeLoan()], nextCursor: null });
      }),
    );

    const user = userEvent.setup();
    renderRoutes('/estoque?aba=emprestimos');

    await screen.findByRole('link', { name: 'Maria Souza' });
    expect(queries[0]).toContain('status=open');

    await pick(user, screen.getByLabelText('Situação'), 'all');
    await waitFor(() => expect(queries.some((q) => q.includes('status=all'))).toBe(true));

    await pick(user, screen.getByLabelText('Atleta'), ATHLETE_MARIA);
    await waitFor(() =>
      expect(queries.some((q) => q.includes(`athleteId=${ATHLETE_MARIA}`))).toBe(true),
    );

    await pick(user, screen.getByLabelText('Item'), ITEM_SHIRT);
    await waitFor(() => expect(queries.some((q) => q.includes(`itemId=${ITEM_SHIRT}`))).toBe(true));
  });

  it('finds an athlete outside the first page by name and keeps them selected as a filter', async () => {
    mockSession(managementUser);
    mockBaseLoanDeps();
    const loanQueries: string[] = [];
    server.use(
      http.get('*/api/athletes', ({ request }) => {
        const search = new URL(request.url).searchParams.get('search') ?? '';
        const athletes = search.toLowerCase().includes('zul')
          ? [
              {
                id: ATHLETE_ZULEICA,
                registrationNumber: 120,
                fullName: 'Zuleica Pereira',
                birthDate: '2011-08-15',
                status: 'active',
                category: null,
                technicalLevel: null,
                modalities: [],
              },
            ]
          : [
              {
                id: ATHLETE_MARIA,
                registrationNumber: 1,
                fullName: 'Maria Souza',
                birthDate: '2012-05-10',
                status: 'active',
                category: null,
                technicalLevel: null,
                modalities: [],
              },
            ];
        return HttpResponse.json({
          view: 'full',
          page: 1,
          pageSize: 100,
          total: 120,
          athletes,
        });
      }),
      http.get('*/api/loans', ({ request }) => {
        loanQueries.push(new URL(request.url).search);
        return HttpResponse.json({ items: [], nextCursor: null });
      }),
    );

    const user = userEvent.setup();
    renderRoutes('/estoque?aba=emprestimos');

    const searchInput = await screen.findByLabelText('Buscar atleta por nome');
    await user.type(searchInput, 'Zul');

    const athleteSelect = screen.getByLabelText('Atleta');
    await pick(user, athleteSelect, 'Zuleica Pereira');
    await waitFor(() =>
      expect(loanQueries.some((q) => q.includes(`athleteId=${ATHLETE_ZULEICA}`))).toBe(true),
    );

    // Clearing the search keeps the chosen athlete selected
    await user.clear(searchInput);
    await inList(user, athleteSelect, (list) =>
      within(list).findByRole('option', { name: 'Maria Souza' }),
    );
    expect(athleteSelect).toHaveValue(ATHLETE_ZULEICA);
  });

  it('shows empty state and error state with retry', async () => {
    mockSession(managementUser);
    mockBaseLoanDeps([]);
    server.use(
      http.get('*/api/loans', () =>
        HttpResponse.json(errorBody('internal', 'err'), { status: 500 }),
      ),
    );

    const user = userEvent.setup();
    renderRoutes('/estoque?aba=emprestimos');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os empréstimos.',
    );

    server.use(http.get('*/api/loans', () => HttpResponse.json({ items: [], nextCursor: null })));
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Nenhum empréstimo em aberto.')).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Emprestar' })).toHaveLength(2);
  });

  it('says nothing matches the filters and "Limpar filtros" brings the open loans back', async () => {
    mockSession(managementUser);
    mockBaseLoanDeps([]);
    const user = userEvent.setup();
    renderRoutes('/estoque?aba=emprestimos');
    await screen.findByText('Nenhum empréstimo em aberto.');
    await user.type(screen.getByLabelText('Buscar atleta por nome'), 'zzz');
    expect(await screen.findByText('Nenhum resultado para os filtros aplicados.')).toBeVisible();
    expect(screen.queryByText('Nenhum empréstimo em aberto.')).not.toBeInTheDocument();

    const clear = screen.getAllByRole('button', { name: 'Limpar filtros' });
    await user.click(clear[clear.length - 1]!);
    expect(screen.getByLabelText('Buscar atleta por nome')).toHaveValue('');
    expect(await screen.findByText('Nenhum empréstimo em aberto.')).toBeVisible();
  });
});

describe('Emprestar dialog', () => {
  it('lists only active variants of active loanable items and sends exact POST /api/loans payload', async () => {
    mockSession(managementUser);
    mockBaseLoanDeps([]);
    const payloads: unknown[] = [];
    server.use(
      http.post('*/api/loans', async ({ request }) => {
        payloads.push(await request.json());
        return HttpResponse.json(makeLoan(), { status: 201 });
      }),
    );

    const user = userEvent.setup();
    renderRoutes('/estoque?aba=emprestimos');

    await user.click(await screen.findByRole('button', { name: 'Emprestar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Emprestar uniforme' });

    const variantSelect = within(dialog).getByLabelText('Item / tamanho');
    await inList(user, variantSelect, async (list) => {
      await within(list).findByRole('option', { name: /Camiseta oficial — M/ });
      expect(
        within(list).getByRole('option', { name: /Camiseta oficial — G/ }),
      ).toBeInTheDocument();
      // Non-loanable item, inactive item, and inactive variant must NOT appear
      expect(
        within(list).queryByRole('option', { name: /Cone de treino/ }),
      ).not.toBeInTheDocument();
      expect(within(list).queryByRole('option', { name: /Short antigo/ })).not.toBeInTheDocument();
      expect(within(list).queryByRole('option', { name: /P antiga/ })).not.toBeInTheDocument();
    });

    await pick(user, within(dialog).getByLabelText('Atleta'), ATHLETE_MARIA);
    await pick(user, variantSelect, VAR_SHIRT_M);
    await user.clear(within(dialog).getByLabelText('Quantidade'));
    await user.type(within(dialog).getByLabelText('Quantidade'), '2');
    fireEvent.change(within(dialog).getByLabelText('Data da entrega (opcional)'), {
      target: { value: '2026-12-05' },
    });
    await user.type(within(dialog).getByLabelText('Observação (opcional)'), 'Competição estadual');
    await user.click(within(dialog).getByRole('button', { name: 'Emprestar' }));

    await waitFor(() => expect(payloads).toHaveLength(1));
    expect(payloads[0]).toEqual({
      athleteId: ATHLETE_MARIA,
      variantId: VAR_SHIRT_M,
      quantity: 2,
      lentOn: '2026-12-05',
      note: 'Competição estadual',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('validates empty fields and future date in pt-BR without English Zod text', async () => {
    mockSession(managementUser);
    mockBaseLoanDeps([]);
    let called = false;
    server.use(
      http.post('*/api/loans', () => {
        called = true;
        return HttpResponse.json(makeLoan(), { status: 201 });
      }),
    );

    const user = userEvent.setup();
    renderRoutes('/estoque?aba=emprestimos');

    await user.click(await screen.findByRole('button', { name: 'Emprestar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Emprestar uniforme' });

    await user.clear(within(dialog).getByLabelText('Quantidade'));
    fireEvent.change(within(dialog).getByLabelText('Data da entrega (opcional)'), {
      target: { value: '2099-01-01' },
    });
    await user.click(within(dialog).getByRole('button', { name: 'Emprestar' }));

    expect(await within(dialog).findByText('Selecione um atleta.')).toBeVisible();
    expect(within(dialog).getByText('Selecione um item e tamanho.')).toBeVisible();
    expect(within(dialog).getByText('Informe uma quantidade válida.')).toBeVisible();
    expect(
      within(dialog).getByText('A data do empréstimo não pode estar no futuro.'),
    ).toBeVisible();
    expect(dialog.textContent).not.toMatch(/Invalid input|expected number|Too small|NaN/i);
    expect(called).toBe(false);
  });

  it.each([
    ['insufficient_stock', 'Estoque insuficiente para esta quantidade.'],
    ['athlete_inactive', 'Não é possível emprestar uniforme para um atleta inativo.'],
    ['variant_inactive', 'Esta variação está inativa e não aceita movimentações ou empréstimos.'],
    ['not_loanable', 'Este item não está marcado para empréstimo.'],
  ])('maps API refusal %s to pt-BR message', async (code, expectedMessage) => {
    mockSession(managementUser);
    mockBaseLoanDeps([]);
    server.use(
      http.post('*/api/loans', () =>
        HttpResponse.json(errorBody(code, 'api error'), { status: 409 }),
      ),
    );

    const user = userEvent.setup();
    renderRoutes('/estoque?aba=emprestimos');

    await user.click(await screen.findByRole('button', { name: 'Emprestar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Emprestar uniforme' });

    await pick(user, within(dialog).getByLabelText('Atleta'), ATHLETE_MARIA);
    await pick(user, within(dialog).getByLabelText('Item / tamanho'), VAR_SHIRT_M);
    await user.click(within(dialog).getByRole('button', { name: 'Emprestar' }));

    expect(await within(dialog).findByText(expectedMessage)).toBeVisible();
    if (code === 'insufficient_stock') {
      const qtyInput = within(dialog).getByLabelText('Quantidade');
      expect(qtyInput).toHaveAttribute('aria-invalid', 'true');
      expect(qtyInput).toHaveAccessibleDescription(expectedMessage);
    }
  });

  it('finds an athlete outside the first page by name in LendDialog, keeps them selected when search changes, and lends', async () => {
    mockSession(managementUser);
    mockBaseLoanDeps([]);
    const payloads: unknown[] = [];
    server.use(
      http.get('*/api/athletes/picker', ({ request }) => {
        const search = new URL(request.url).searchParams.get('search') ?? '';
        const athletes = search.toLowerCase().includes('zul')
          ? [
              {
                id: ATHLETE_ZULEICA,
                fullName: 'Zuleica Pereira',
                category: null,
                technicalLevel: null,
                modalities: [],
              },
            ]
          : [
              {
                id: ATHLETE_MARIA,
                fullName: 'Maria Souza',
                category: null,
                technicalLevel: null,
                modalities: [],
              },
            ];
        return HttpResponse.json({
          page: 1,
          pageSize: 100,
          total: 120,
          athletes,
        });
      }),
      http.post('*/api/loans', async ({ request }) => {
        payloads.push(await request.json());
        return HttpResponse.json(
          makeLoan({ athleteId: ATHLETE_ZULEICA, athleteName: 'Zuleica Pereira' }),
          { status: 201 },
        );
      }),
    );

    const user = userEvent.setup();
    renderRoutes('/estoque?aba=emprestimos');

    await user.click(await screen.findByRole('button', { name: 'Emprestar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Emprestar uniforme' });

    const searchInput = within(dialog).getByLabelText('Buscar atleta por nome');
    await user.type(searchInput, 'Zul');

    const athleteSelect = within(dialog).getByLabelText('Atleta');
    await pick(user, athleteSelect, 'Zuleica Pereira');

    // Changing search keeps Zuleica selected
    await user.clear(searchInput);
    await inList(user, athleteSelect, (list) =>
      within(list).findByRole('option', { name: 'Maria Souza' }),
    );
    expect(athleteSelect).toHaveValue(ATHLETE_ZULEICA);

    await pick(user, within(dialog).getByLabelText('Item / tamanho'), VAR_SHIRT_M);
    await user.click(within(dialog).getByRole('button', { name: 'Emprestar' }));

    await waitFor(() =>
      expect(payloads).toEqual([
        {
          athleteId: ATHLETE_ZULEICA,
          variantId: VAR_SHIRT_M,
          quantity: 1,
        },
      ]),
    );
  });

  it('shows pt-BR error with retry when athlete or item queries fail in LendDialog', async () => {
    mockSession(managementUser);
    mockBaseLoanDeps([]);
    let athletesFail = true;
    let itemsFail = true;
    server.use(
      http.get('*/api/athletes/picker', () => {
        if (athletesFail) {
          return HttpResponse.json(errorBody('internal', 'err'), { status: 500 });
        }
        return HttpResponse.json({
          page: 1,
          pageSize: 100,
          total: 1,
          athletes: [
            {
              id: ATHLETE_MARIA,
              fullName: 'Maria Souza',
              category: null,
              technicalLevel: null,
              modalities: [],
            },
          ],
        });
      }),
      http.get('*/api/inventory/items', () => {
        if (itemsFail) {
          return HttpResponse.json(errorBody('internal', 'err'), { status: 500 });
        }
        return HttpResponse.json([shirtItem]);
      }),
    );

    const user = userEvent.setup();
    renderRoutes('/estoque?aba=emprestimos');

    await user.click(await screen.findByRole('button', { name: 'Emprestar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Emprestar uniforme' });

    expect(await within(dialog).findByText('Não foi possível carregar os atletas.')).toBeVisible();
    expect(
      await within(dialog).findByText('Não foi possível carregar os itens do estoque.'),
    ).toBeVisible();

    athletesFail = false;
    itemsFail = false;
    const retryButtons = within(dialog).getAllByRole('button', { name: 'Tentar novamente' });
    expect(retryButtons).toHaveLength(2);

    await user.click(retryButtons[0]!);
    await inList(user, within(dialog).getByLabelText('Atleta'), (list) =>
      within(list).findByRole('option', { name: 'Maria Souza' }),
    );

    await user.click(within(dialog).getByRole('button', { name: 'Tentar novamente' }));
    await inList(user, within(dialog).getByLabelText('Item / tamanho'), (list) =>
      within(list).findByRole('option', { name: /Camiseta oficial — M/ }),
    );
  });

  it('shows Emprestar button on /estoque/itens/:id for loanable item and hides it for non-loanable item', async () => {
    mockSession(managementUser);
    mockBaseLoanDeps([]);
    server.use(
      http.get(`*/api/inventory/items/${ITEM_SHIRT}`, () => HttpResponse.json(shirtItem)),
      http.get(`*/api/inventory/items/${ITEM_CONE}`, () => HttpResponse.json(coneItem)),
      http.get('*/api/inventory/movements', () =>
        HttpResponse.json({ items: [], nextCursor: null }),
      ),
    );

    const user = userEvent.setup();
    renderRoutes(`/estoque/itens/${ITEM_SHIRT}`);
    await screen.findByRole('heading', { name: 'Camiseta oficial', level: 1 });

    await user.click(screen.getByRole('button', { name: 'Emprestar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Emprestar uniforme' });
    const variantSelect = within(dialog).getByLabelText('Item / tamanho');
    await inList(user, variantSelect, (list) => {
      expect(within(list).getByRole('option', { name: /M/ })).toBeInTheDocument();
      expect(within(list).queryByRole('option', { name: /P antiga/ })).not.toBeInTheDocument();
    });
    cleanup();

    renderRoutes(`/estoque/itens/${ITEM_CONE}`);
    await screen.findByRole('heading', { name: 'Cone de treino', level: 1 });
    expect(screen.queryByRole('button', { name: 'Emprestar' })).not.toBeInTheDocument();
  });
});

describe('Devolver dialog', () => {
  it('defaults to outstanding quantity, sends POST /api/loans/:id/return, and updates partial return counts', async () => {
    mockSession(managementUser);
    let currentLoan = makeLoan({ quantity: 3, returnedQuantity: 0, outstandingQuantity: 3 });
    mockBaseLoanDeps([currentLoan]);
    const payloads: unknown[] = [];
    server.use(
      http.get('*/api/loans', () => HttpResponse.json({ items: [currentLoan], nextCursor: null })),
      http.post(`*/api/loans/${LOAN_1}/return`, async ({ request }) => {
        const body = (await request.json()) as { quantity: number };
        payloads.push(body);
        currentLoan = makeLoan({
          quantity: 3,
          returnedQuantity: body.quantity,
          outstandingQuantity: 3 - body.quantity,
        });
        return HttpResponse.json(currentLoan);
      }),
    );

    const user = userEvent.setup();
    renderRoutes('/estoque?aba=emprestimos');

    await screen.findByRole('link', { name: 'Maria Souza' });
    await user.click(screen.getByRole('button', { name: /^Devolver / }));
    const dialog = await screen.findByRole('dialog', { name: 'Devolver uniforme' });

    const qtyInput = within(dialog).getByLabelText('Quantidade a devolver');
    expect(qtyInput).toHaveValue(3);

    await user.clear(qtyInput);
    await user.type(qtyInput, '1');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar devolução' }));

    await waitFor(() => expect(payloads).toEqual([{ quantity: 1 }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText(/devolvidos 1 de 3/i)).toBeVisible();
  });

  it('blocks quantity larger than outstanding or empty in pt-BR and shows API loan_over_return / loan_closed', async () => {
    mockSession(managementUser);
    mockBaseLoanDeps([makeLoan({ quantity: 3, returnedQuantity: 1, outstandingQuantity: 2 })]);
    let called = false;
    server.use(
      http.post(`*/api/loans/${LOAN_1}/return`, () => {
        called = true;
        return HttpResponse.json(errorBody('loan_over_return', 'over'), { status: 409 });
      }),
    );

    const user = userEvent.setup();
    renderRoutes('/estoque?aba=emprestimos');

    await screen.findByRole('link', { name: 'Maria Souza' });
    await user.click(screen.getByRole('button', { name: /^Devolver / }));
    const dialog = await screen.findByRole('dialog', { name: 'Devolver uniforme' });
    const qtyInput = within(dialog).getByLabelText('Quantidade a devolver');

    // Empty quantity
    await user.clear(qtyInput);
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar devolução' }));
    expect(await within(dialog).findByText('Informe uma quantidade válida.')).toBeVisible();
    expect(dialog.textContent).not.toMatch(/Invalid input|expected number|NaN/i);
    expect(called).toBe(false);

    // Over-return blocked client-side
    await user.type(qtyInput, '5');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar devolução' }));
    expect(
      await within(dialog).findByText(
        'A quantidade informada é maior do que a que ainda está emprestada.',
      ),
    ).toBeVisible();
    expect(called).toBe(false);

    // Valid client-side quantity, server responds 409 loan_over_return
    await user.clear(qtyInput);
    await user.type(qtyInput, '2');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar devolução' }));
    expect(
      await within(dialog).findByText(
        'A quantidade informada é maior do que a que ainda está emprestada.',
      ),
    ).toBeVisible();
    expect(called).toBe(true);

    // Server responds 409 loan_closed
    server.use(
      http.post(`*/api/loans/${LOAN_1}/return`, () =>
        HttpResponse.json(errorBody('loan_closed', 'closed'), { status: 409 }),
      ),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar devolução' }));
    expect(await within(dialog).findByText('Este empréstimo já foi encerrado.')).toBeVisible();
  });
});

describe('Perdido dialog', () => {
  it('validates blank note and invalid quantity in pt-BR and sends POST /api/loans/:id/lost', async () => {
    mockSession(managementUser);
    mockBaseLoanDeps([makeLoan({ quantity: 2, returnedQuantity: 0, outstandingQuantity: 2 })]);
    const payloads: unknown[] = [];
    server.use(
      http.post(`*/api/loans/${LOAN_1}/lost`, async ({ request }) => {
        payloads.push(await request.json());
        return HttpResponse.json(
          makeLoan({ quantity: 2, lostQuantity: 1, outstandingQuantity: 1 }),
        );
      }),
    );

    const user = userEvent.setup();
    renderRoutes('/estoque?aba=emprestimos');

    await screen.findByRole('link', { name: 'Maria Souza' });
    await user.click(screen.getByRole('button', { name: /^Marcar como perdido/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar perda' });

    const qtyInput = within(dialog).getByLabelText('Quantidade perdida');
    const noteInput = within(dialog).getByLabelText('Observação');

    // Blank note + empty quantity
    await user.clear(qtyInput);
    await user.type(noteInput, '   ');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar perda' }));

    expect(await within(dialog).findByText('Informe uma quantidade válida.')).toBeVisible();
    expect(within(dialog).getByText('Informe uma observação sobre a perda.')).toBeVisible();
    expect(dialog.textContent).not.toMatch(/Invalid input|expected number|Too small|NaN/i);
    expect(payloads).toHaveLength(0);

    // Quantity larger than outstanding blocked client-side on the field
    await user.type(qtyInput, '5');
    await user.clear(noteInput);
    await user.type(noteInput, 'Esquecida no ginásio');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar perda' }));
    expect(
      await within(dialog).findByText(
        'A quantidade informada é maior do que a que ainda está emprestada.',
      ),
    ).toBeVisible();
    expect(qtyInput).toHaveAttribute('aria-invalid', 'true');
    expect(qtyInput).toHaveAccessibleDescription(
      'A quantidade informada é maior do que a que ainda está emprestada.',
    );
    expect(payloads).toHaveLength(0);

    // Valid submit
    await user.clear(qtyInput);
    await user.type(qtyInput, '1');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar perda' }));

    await waitFor(() => expect(payloads).toEqual([{ quantity: 1, note: 'Esquecida no ginásio' }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

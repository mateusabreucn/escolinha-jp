import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  guardianUser,
  managementUser,
  mockCatalogs,
  mockCoachGuardians,
  mockCoachProfile,
  mockGuardians,
  mockHealth,
  mockProfile,
  trackRequests,
} from './test-fixtures';
import { pick } from '@/test/select';

const PATH = `/atletas/${ATHLETE_ID}`;
const ITEM_SHIRT = '33333333-3333-4333-8333-333333333333';
const VAR_SHIRT_M = '55555555-5555-4555-8555-555555555555';
const LOAN_OPEN = '99999999-9999-4999-8999-999999999991';
const LOAN_CLOSED = '99999999-9999-4999-8999-999999999992';

const shirtItem = {
  id: ITEM_SHIRT,
  categoryId: '11111111-1111-4111-8111-111111111111',
  categoryName: 'Uniformes',
  name: 'Camiseta oficial',
  description: null,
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
  ],
};

beforeEach(() => {
  mockCatalogs();
});

describe('Uniformes emprestados section on athlete profile', () => {
  it('shows open and closed loans for management and allows lending directly to the athlete', async () => {
    mockSession(managementUser);
    mockProfile();
    mockGuardians();
    const lendPayloads: unknown[] = [];
    server.use(
      http.get(`*/api/athletes/${ATHLETE_ID}/loans`, () =>
        HttpResponse.json({
          items: [
            {
              id: LOAN_OPEN,
              itemName: 'Camiseta oficial',
              variantLabel: 'M',
              quantity: 2,
              returnedQuantity: 1,
              lostQuantity: 0,
              outstandingQuantity: 1,
              note: null,
              lentAt: '2026-12-01T12:00:00.000Z',
              closedAt: null,
            },
            {
              id: LOAN_CLOSED,
              itemName: 'Short oficial',
              variantLabel: 'P',
              quantity: 1,
              returnedQuantity: 1,
              lostQuantity: 0,
              outstandingQuantity: 0,
              note: null,
              lentAt: '2026-11-10T12:00:00.000Z',
              closedAt: '2026-11-20T12:00:00.000Z',
            },
          ],
        }),
      ),
      http.get('*/api/inventory/items', () => HttpResponse.json([shirtItem])),
      http.post('*/api/loans', async ({ request }) => {
        lendPayloads.push(await request.json());
        return HttpResponse.json(
          {
            id: '99999999-9999-4999-8999-999999999993',
            athleteId: ATHLETE_ID,
            athleteName: 'Maria Souza',
            athleteInactive: false,
            itemId: ITEM_SHIRT,
            itemName: 'Camiseta oficial',
            variantId: VAR_SHIRT_M,
            variantLabel: 'M',
            quantity: 1,
            returnedQuantity: 0,
            lostQuantity: 0,
            outstandingQuantity: 1,
            note: null,
            lentBy: { userId: 'user-management', name: 'Mara Gestora' },
            lentAt: '2026-12-11T12:00:00.000Z',
            closedAt: null,
            createdAt: '2026-12-11T12:00:00.000Z',
          },
          { status: 201 },
        );
      }),
    );

    const user = userEvent.setup();
    renderRoutes(PATH);

    const heading = await screen.findByRole('heading', { name: 'Uniformes emprestados' });
    const section = heading.closest('section')!;
    expect(await within(section).findByText(/Camiseta oficial/)).toBeVisible();
    expect(within(section).getByText(/devolvidos 1 de 2/i)).toBeVisible();
    expect(within(section).getByText(/Short oficial/)).toBeVisible();
    expect(within(section).getByText('Devolvido')).toBeVisible();
    expect(within(section).getByRole('button', { name: 'Devolver' })).toBeVisible();
    expect(within(section).getByRole('button', { name: 'Perdido' })).toBeVisible();

    await user.click(within(section).getByRole('button', { name: 'Emprestar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Emprestar uniforme' });
    expect(within(dialog).getByText(/Maria Souza/)).toBeVisible();
    await pick(user, within(dialog).getByLabelText('Item / tamanho'), VAR_SHIRT_M);
    await user.click(within(dialog).getByRole('button', { name: 'Emprestar' }));

    await waitFor(() =>
      expect(lendPayloads).toEqual([
        {
          athleteId: ATHLETE_ID,
          variantId: VAR_SHIRT_M,
          quantity: 1,
        },
      ]),
    );
  });

  it('refreshes the athlete profile loan counts immediately after a partial return', async () => {
    mockSession(managementUser);
    mockProfile();
    mockGuardians();
    let currentLoan = {
      id: LOAN_OPEN,
      itemName: 'Camiseta oficial',
      variantLabel: 'M',
      quantity: 2,
      returnedQuantity: 0,
      lostQuantity: 0,
      outstandingQuantity: 2,
      note: null,
      lentAt: '2026-12-01T12:00:00.000Z',
      closedAt: null,
    };
    server.use(
      http.get(`*/api/athletes/${ATHLETE_ID}/loans`, () =>
        HttpResponse.json({ items: [currentLoan] }),
      ),
      http.post(`*/api/loans/${LOAN_OPEN}/return`, async ({ request }) => {
        const body = (await request.json()) as { quantity: number };
        currentLoan = {
          ...currentLoan,
          returnedQuantity: currentLoan.returnedQuantity + body.quantity,
          outstandingQuantity: currentLoan.outstandingQuantity - body.quantity,
        };
        return HttpResponse.json({
          ...currentLoan,
          athleteId: ATHLETE_ID,
          athleteName: 'Maria Souza',
          athleteInactive: false,
          itemId: ITEM_SHIRT,
          variantId: VAR_SHIRT_M,
          lentBy: { userId: 'user-management', name: 'Mara Gestora' },
          createdAt: '2026-12-01T12:00:00.000Z',
        });
      }),
    );

    const user = userEvent.setup();
    renderRoutes(PATH);

    const heading = await screen.findByRole('heading', { name: 'Uniformes emprestados' });
    const section = heading.closest('section')!;
    expect(await within(section).findByText('2 un.')).toBeVisible();

    await user.click(within(section).getByRole('button', { name: 'Devolver' }));
    const dialog = await screen.findByRole('dialog', { name: 'Devolver uniforme' });
    const qtyInput = within(dialog).getByLabelText('Quantidade a devolver');
    await user.clear(qtyInput);
    await user.type(qtyInput, '1');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar devolução' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await within(section).findByText(/devolvidos 1 de 2/i)).toBeVisible();
  });

  it('is NOT rendered for a coach and sends no loans or inventory requests', async () => {
    mockSession(coachUser);
    mockCoachProfile();
    mockHealth();
    mockCoachGuardians();
    const requests = trackRequests();

    renderRoutes(PATH);
    await screen.findByRole('heading', { level: 1, name: 'Maria Souza' });

    expect(
      screen.queryByRole('heading', { name: 'Uniformes emprestados' }),
    ).not.toBeInTheDocument();
    expect(requests.urls.filter((url) => /\/loans|\/inventory/.test(url))).toEqual([]);
    requests.stop();
  });

  it('is NOT rendered on the staff profile for a guardian and sends no loans or inventory requests', async () => {
    mockSession(guardianUser);
    mockProfile();
    mockGuardians();
    const requests = trackRequests();

    renderRoutes(PATH);
    await screen.findByRole('heading', { level: 1, name: 'Maria Souza' });

    expect(
      screen.queryByRole('heading', { name: 'Uniformes emprestados' }),
    ).not.toBeInTheDocument();
    expect(requests.urls.filter((url) => /\/loans|\/inventory/.test(url))).toEqual([]);
    requests.stop();
  });
});

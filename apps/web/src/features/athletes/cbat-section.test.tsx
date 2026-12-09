import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  cbat,
  coachCbat,
  coachProfile,
  guardianUser,
  historyEntry,
  managementUser,
  mockCatalogs,
  mockCbat,
  mockCoachGuardians,
  mockCoachProfile,
  mockGuardians,
  mockHealth,
  mockProfile,
  mockWrite,
  selfUser,
} from './test-fixtures';

const PATH = `/atletas/${ATHLETE_ID}`;

beforeEach(() => {
  mockCatalogs();
});

function section() {
  return screen.findByRole('group', { name: 'CBAt' });
}

describe('CBAt section of the profile (M7-D30)', () => {
  describe('for management', () => {
    beforeEach(() => {
      mockSession(managementUser);
      mockProfile();
      mockGuardians();
    });

    it('shows the number, the validity and the SUS card number in the Dados tab', async () => {
      mockCbat();
      renderRoutes(PATH);
      const group = await section();
      expect(within(group).getByLabelText('Nº de registro CBAt')).toHaveValue('123456');
      expect(within(group).getByLabelText('Inscrição válida até')).toHaveValue('2027-03-31');
      expect(within(group).getByLabelText('Cartão SUS')).toHaveValue('898001234567890');
    });

    it('shows empty fields when nothing is registered', async () => {
      mockCbat(cbat({ cbatNumber: null, cbatInscriptionValidUntil: null, susCardNumber: null }));
      renderRoutes(PATH);
      const group = await section();
      expect(within(group).getByLabelText('Nº de registro CBAt')).toHaveValue('');
      expect(within(group).getByLabelText('Cartão SUS')).toHaveValue('');
    });

    it('sends only the changed fields and confirms the save', async () => {
      mockCbat();
      const bodies = mockWrite('patch', '*/api/athletes/:id/cbat', () =>
        HttpResponse.json(cbat({ cbatNumber: '777' })),
      );
      renderRoutes(PATH);
      const group = await section();
      const number = within(group).getByLabelText('Nº de registro CBAt');
      await userEvent.clear(number);
      await userEvent.type(number, '777');
      await userEvent.click(within(group).getByRole('button', { name: 'Salvar dados da CBAt' }));
      expect(await within(group).findByText('Dados da CBAt salvos.')).toBeVisible();
      expect(bodies).toEqual([{ cbatNumber: '777' }]);
    });

    it('clears a field by sending null', async () => {
      mockCbat();
      const bodies = mockWrite('patch', '*/api/athletes/:id/cbat', () =>
        HttpResponse.json(cbat({ susCardNumber: null })),
      );
      renderRoutes(PATH);
      const group = await section();
      await userEvent.clear(within(group).getByLabelText('Cartão SUS'));
      await userEvent.click(within(group).getByRole('button', { name: 'Salvar dados da CBAt' }));
      await within(group).findByText('Dados da CBAt salvos.');
      expect(bodies).toEqual([{ susCardNumber: null }]);
    });

    it('says there is nothing to save and sends no request', async () => {
      mockCbat();
      const bodies = mockWrite('patch', '*/api/athletes/:id/cbat');
      renderRoutes(PATH);
      const group = await section();
      await userEvent.click(within(group).getByRole('button', { name: 'Salvar dados da CBAt' }));
      expect(await within(group).findByText('Nenhuma alteração para salvar.')).toBeVisible();
      expect(bodies).toEqual([]);
    });

    it('refuses a SUS number that is not 15 digits and a CBAt number with letters, without a request', async () => {
      mockCbat(cbat({ cbatNumber: null, susCardNumber: null }));
      const bodies = mockWrite('patch', '*/api/athletes/:id/cbat');
      renderRoutes(PATH);
      const group = await section();
      await userEvent.type(within(group).getByLabelText('Cartão SUS'), '12345');
      await userEvent.type(within(group).getByLabelText('Nº de registro CBAt'), '12ab');
      await userEvent.click(within(group).getByRole('button', { name: 'Salvar dados da CBAt' }));
      expect(
        await within(group).findByText('O número do Cartão SUS deve ter 15 dígitos.'),
      ).toBeVisible();
      expect(
        within(group).getByText('Informe só números, com no máximo 12 dígitos.'),
      ).toBeVisible();
      expect(bodies).toEqual([]);
    });

    it('accepts a SUS number typed with spaces', async () => {
      mockCbat(cbat({ susCardNumber: null }));
      const bodies = mockWrite('patch', '*/api/athletes/:id/cbat', () => HttpResponse.json(cbat()));
      renderRoutes(PATH);
      const group = await section();
      await userEvent.type(within(group).getByLabelText('Cartão SUS'), '898 0012 3456 7890');
      await userEvent.click(within(group).getByRole('button', { name: 'Salvar dados da CBAt' }));
      await within(group).findByText('Dados da CBAt salvos.');
      // The API stores the 15 digits: the printed separators are dropped before sending.
      expect(bodies).toEqual([{ susCardNumber: '898001234567890' }]);
    });

    it('shows the API message when the CBAt number belongs to another athlete', async () => {
      mockCbat();
      mockWrite('patch', '*/api/athletes/:id/cbat', () =>
        HttpResponse.json(
          errorBody(
            'cbat_number_taken',
            'Este número de registro CBAt já está cadastrado para outro atleta.',
          ),
          { status: 409 },
        ),
      );
      renderRoutes(PATH);
      const group = await section();
      const number = within(group).getByLabelText('Nº de registro CBAt');
      await userEvent.clear(number);
      await userEvent.type(number, '999');
      await userEvent.click(within(group).getByRole('button', { name: 'Salvar dados da CBAt' }));
      expect(
        await within(group).findByText(
          'Este número de registro CBAt já está cadastrado para outro atleta.',
        ),
      ).toBeVisible();
    });

    it('shows an error with a retry when the data cannot be loaded', async () => {
      let calls = 0;
      server.use(
        http.get('*/api/athletes/:id/cbat', () => {
          calls += 1;
          return calls === 1
            ? HttpResponse.json(errorBody('internal', 'Erro.'), { status: 500 })
            : HttpResponse.json(cbat());
        }),
      );
      renderRoutes(PATH);
      expect(await screen.findByText('Não foi possível carregar os dados da CBAt.')).toBeVisible();
      await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
      expect(await screen.findByLabelText('Cartão SUS')).toHaveValue('898001234567890');
    });

    it('names the CBAt fields in pt-BR in the history', async () => {
      mockCbat();
      server.use(
        http.get('*/api/athletes/:id/history', () =>
          HttpResponse.json({
            nextCursor: null,
            entries: [
              historyEntry({
                action: 'athlete.cbat_update',
                changes: [
                  { kind: 'changed', field: 'cbatNumber', before: null, after: '123' },
                  {
                    kind: 'changed',
                    field: 'cbatInscriptionValidUntil',
                    before: null,
                    after: '2027-03-31',
                  },
                  { kind: 'redacted', field: 'susCardNumber' },
                ],
              }),
            ],
          }),
        ),
      );
      renderRoutes(PATH);
      await userEvent.click(await screen.findByRole('tab', { name: 'Histórico' }));
      expect(
        await screen.findByText(
          'Campos alterados: Nº de registro CBAt, Inscrição CBAt válida até, Cartão SUS',
        ),
      ).toBeVisible();
    });
  });

  it('lets the athlete and a guardian edit their own data', async () => {
    for (const user of [selfUser, guardianUser]) {
      mockSession(user);
      mockProfile();
      mockGuardians();
      mockCbat();
      renderRoutes(`/minha-area/${ATHLETE_ID}?aba=dados`);
      const group = await section();
      expect(within(group).getByLabelText('Cartão SUS')).toBeVisible();
      expect(within(group).getByRole('button', { name: 'Salvar dados da CBAt' })).toBeVisible();
      document.body.innerHTML = '';
    }
  });

  describe('for a coach of the athlete', () => {
    beforeEach(() => {
      mockSession(coachUser);
      mockCoachProfile(coachProfile());
      mockHealth();
      mockCoachGuardians();
    });

    it('shows the number and the validity as text and never the SUS card number', async () => {
      mockCbat(coachCbat());
      renderRoutes(PATH);
      const group = await section();
      expect(within(group).getByText('123456')).toBeVisible();
      expect(within(group).getByText('31/03/2027')).toBeVisible();
      expect(within(group).queryByText('Cartão SUS')).not.toBeInTheDocument();
      expect(screen.queryByText(/898001234567890/)).not.toBeInTheDocument();
      expect(group.querySelectorAll('input, select, textarea, button')).toHaveLength(0);
    });

    it('does not show the SUS card number even if the response carried it', async () => {
      // The panel follows the view the API chose; a coach view never has the field to show.
      mockCbat({ ...coachCbat(), susCardNumber: '898001234567890' } as never);
      renderRoutes(PATH);
      const group = await section();
      expect(within(group).queryByText('Cartão SUS')).not.toBeInTheDocument();
      await waitFor(() => expect(screen.queryByText(/898001234567890/)).not.toBeInTheDocument());
    });

    it('reads "Não informado" for an empty number', async () => {
      mockCbat(coachCbat({ cbatNumber: null, cbatInscriptionValidUntil: null }));
      renderRoutes(PATH);
      const group = await section();
      expect(within(group).getAllByText('Não informado')).toHaveLength(2);
    });
  });
});

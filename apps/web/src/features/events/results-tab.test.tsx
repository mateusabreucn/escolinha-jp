import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { errorBody } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { BRUNO, CARLA, participationOf } from './participant-fixtures';
import {
  LONG_JUMP,
  MIDDLE,
  mockDisciplines,
  mockResults,
  openResults,
  result,
  startedOneDay,
} from './result-fixtures';
import { mockWrite, useFixedToday } from './test-fixtures';

useFixedToday();

const EMPTY = 'Nenhum resultado lançado ainda.';
const bruno = {
  athleteId: BRUNO,
  athleteName: 'Bruno Souza',
  participationId: participationOf(BRUNO),
};
const carla = {
  athleteId: CARLA,
  athleteName: 'Carla Dias',
  participationId: participationOf(CARLA),
};
const group = (name: string) => screen.findByRole('list', { name });
const names = (list: HTMLElement) =>
  within(list)
    .getAllByRole('heading', { level: 3 })
    .map((heading) => heading.textContent);

describe('the date of each result', () => {
  it('is listed with the result when the event lasts more than one day', async () => {
    mockDisciplines();
    mockResults(() => [
      result({ ...bruno, resultDate: '2026-12-08' }),
      result({ ...carla, resultDate: '2026-12-09' }),
    ]);
    await openResults({ coach: true });
    const list = await group('100 m · Final');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    const [first, second] = items.map((item) => within(item));
    expect(first?.getByText('Data da prova')).toBeVisible();
    expect(first?.getByText('08/12/2026')).toBeVisible();
    expect(second?.getByText('09/12/2026')).toBeVisible();
  });

  it('is left out when the event has one day only', async () => {
    mockDisciplines();
    mockResults(() => [result({ ...bruno })]);
    await openResults({ coach: true, event: startedOneDay });
    const list = await group('100 m · Final');
    expect(within(list).queryByText('Data da prova')).toBeNull();
    expect(within(list).queryByText('07/12/2026')).toBeNull();
  });
});

describe('the "Resultados" tab', () => {
  it('appears from the event day, even before the start time', async () => {
    mockResults(() => []);
    await openResults({
      event: { startsAt: '2026-12-08T22:00:00.000Z', endsAt: '2026-12-08T23:00:00.000Z' },
    });
    expect(screen.getByRole('tab', { name: 'Resultados' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await screen.findByText(EMPTY)).toBeVisible();
  });

  it('is not offered before the event day', async () => {
    await openResults({
      event: { startsAt: '2026-12-09T11:00:00.000Z', endsAt: '2026-12-09T21:00:00.000Z' },
    });
    expect(screen.queryByRole('tab', { name: 'Resultados' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Detalhes' })).toHaveAttribute('aria-selected', 'true');
  });

  it('has loading, error and empty states', async () => {
    server.use(http.get('*/api/events/:id/results', () => new HttpResponse(null, { status: 500 })));
    await openResults({ coach: true });
    expect(await screen.findByText('Não foi possível carregar os resultados.')).toBeVisible();
    mockResults(() => []);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText(EMPTY)).toBeVisible();
  });

  it('shows the loading state while reading', async () => {
    server.use(http.get('*/api/events/:id/results', () => new Promise<never>(() => undefined)));
    await openResults({ coach: true });
    expect(within(screen.getByRole('tabpanel')).getByRole('status')).toHaveTextContent(
      'Carregando…',
    );
  });

  it('says when the results may not be read', async () => {
    server.use(
      http.get('*/api/events/:id/results', () =>
        HttpResponse.json(errorBody('forbidden', 'Você não tem permissão para isso.'), {
          status: 403,
        }),
      ),
    );
    await openResults({ coach: true });
    expect(await screen.findByText('Você não tem permissão para ver isto.')).toBeVisible();
  });

  it('groups by discipline and phase and sorts by athlete name, never by mark', async () => {
    mockResults(() => [
      result({ ...carla, mark: '11,00', markValue: 11000, position: 1 }),
      result({ ...bruno, mark: '12,00', markValue: 12000, position: 2 }),
      result({ mark: '13,00', markValue: 13000, position: 3 }),
      result({ ...bruno, phase: 'heat' }),
      result({
        discipline: { id: MIDDLE.id, name: MIDDLE.name, measurement: 'time' },
        phase: 'single',
      }),
    ]);
    await openResults({ coach: true });
    expect(names(await group('100 m · Final'))).toEqual(['Ana Lima', 'Bruno Souza', 'Carla Dias']);
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      '100 m · Eliminatória',
      '100 m · Final',
      '800 m · Prova única',
    ]);
  });

  it('shows the CBAt data of a row and its medal', async () => {
    mockResults(() => [
      result({
        mark: '12,34',
        markValue: 12340,
        position: 2,
        heatNumber: 3,
        lane: 4,
        bib: '127',
        wind: 1.8,
        timing: 'manual',
        qualification: 'by_time',
        medal: 'silver',
        notes: 'Largada refeita',
        points: 650,
        enteredAs: 'family',
      }),
    ]);
    await openResults({ coach: true });
    const row = await screen.findByRole('listitem', { name: 'Ana Lima' });
    for (const text of [
      'Concluiu a prova',
      '12"34',
      '2º',
      '3',
      '4',
      '127',
      '+1,8 m/s',
      'Manual',
      'Classificado por tempo (q)',
      'Sub-14',
      '650',
      'Largada refeita',
      'Medalha de prata',
      'Informado pelo atleta ou responsável',
    ]) {
      expect(within(row).getByText(text)).toBeVisible();
    }
  });

  it('shows the attempts of a field event and the rule of a disqualification', async () => {
    mockResults(() => [
      result({
        discipline: { id: LONG_JUMP.id, name: LONG_JUMP.name, measurement: 'distance' },
        mark: '5,20',
        markValue: 5200,
        attempts: [
          { outcome: 'mark', mark: '5,20', wind: '+0,4' },
          { outcome: 'foul' },
          { outcome: 'pass' },
        ],
      }),
      result({ ...bruno, status: 'dq', dqRule: 'TR16.8', mark: null, markValue: null }),
    ]);
    await openResults({ coach: true });
    const ana = await screen.findByRole('listitem', { name: 'Ana Lima' });
    expect(within(ana).getByText('1ª: 5,20 (+0,4) · 2ª: Nulo · 3ª: Passou')).toBeVisible();
    const dq = await screen.findByRole('listitem', { name: 'Bruno Souza' });
    expect(within(dq).getByText('Desclassificado')).toBeVisible();
    expect(within(dq).getByText('TR16.8')).toBeVisible();
  });

  it('shows the heights of a vertical jump', async () => {
    mockResults(() => [
      result({
        discipline: { id: 'high', name: 'Salto em altura', measurement: 'height' },
        mark: '1,45',
        markValue: 1450,
        attempts: [
          { height: '1,40', sequence: 'O' },
          { height: '1,45', sequence: 'XO' },
        ],
      }),
    ]);
    await openResults({ coach: true });
    expect(await screen.findByText('1,40 O · 1,45 XO')).toBeVisible();
  });

  it('reads the list again when a change is refused', async () => {
    let rows = [result()];
    mockResults(() => rows);
    mockWrite('delete', '*/api/competition-results/:id', () => {
      rows = [];
      return HttpResponse.json(errorBody('result_not_found', 'Resultado não encontrado.'), {
        status: 404,
      });
    });
    const { user } = await openResults({ coach: true });
    await user.click(await screen.findByRole('button', { name: 'Excluir' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Excluir' }),
    );
    expect(await screen.findByText(EMPTY)).toBeVisible();
    expect(within(screen.getByRole('alertdialog')).getByRole('alert')).toBeVisible();
  });

  it('offers to change only what the API lets the caller change', async () => {
    mockResults(() => [result({ canEdit: false }), result({ ...bruno })]);
    await openResults({ coach: true });
    const ana = await screen.findByRole('listitem', { name: 'Ana Lima' });
    expect(within(ana).queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(within(ana).queryByRole('button', { name: 'Excluir' })).toBeNull();
    const other = screen.getByRole('listitem', { name: 'Bruno Souza' });
    expect(within(other).getByRole('button', { name: 'Editar' })).toBeVisible();
    expect(within(other).getByRole('button', { name: 'Excluir' })).toBeVisible();
  });

  it('offers no new result on a cancelled event', async () => {
    mockResults(() => [result({ canEdit: false })]);
    await openResults({
      coach: true,
      event: { cancelledAt: '2026-12-02T12:00:00.000Z', cancelReason: 'Chuva forte' },
    });
    await screen.findByRole('listitem', { name: 'Ana Lima' });
    expect(screen.queryByRole('button', { name: 'Lançar resultado' })).toBeNull();
  });

  it('deletes a result after a confirmation', async () => {
    let rows = [result()];
    mockResults(() => rows);
    mockDisciplines();
    const bodies = mockWrite('delete', '*/api/competition-results/:id', () => {
      rows = [];
      return new HttpResponse(null, { status: 204 });
    });
    const { user } = await openResults({ coach: true });
    await user.click(await screen.findByRole('button', { name: 'Excluir' }));
    const dialog = screen.getByRole('alertdialog', {
      name: 'Excluir o resultado de Ana Lima em 100 m (Final)?',
    });
    expect(bodies).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(await screen.findByText(EMPTY)).toBeVisible();
    expect(bodies).toHaveLength(1);
  });

  it('says why a deletion was refused', async () => {
    mockResults(() => [result()]);
    const message = 'Resultado não encontrado.';
    mockWrite('delete', '*/api/competition-results/:id', () =>
      HttpResponse.json(errorBody('result_not_found', message), { status: 404 }),
    );
    const { user } = await openResults({ coach: true });
    await user.click(await screen.findByRole('button', { name: 'Excluir' }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent(message));
  });
});

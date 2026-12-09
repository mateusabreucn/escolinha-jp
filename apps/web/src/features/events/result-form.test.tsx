import type { CompetitionResult } from '@escolinha/api-client';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { errorBody } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { ANA, BRUNO, listRow, mockParticipantList, participationOf } from './participant-fixtures';
import {
  COMBINED,
  HIGH_JUMP,
  LONG_JUMP,
  mockDisciplines,
  MIDDLE,
  mockResults,
  openEditResult,
  openNewResult,
  openResults,
  result,
  SPRINT,
  startedOneDay,
} from './result-fixtures';
import { CATEGORY_16, mockWrite, useFixedToday } from './test-fixtures';

useFixedToday();

const RESULTS_PATH = '*/api/participations/:id/results';
const RESULT_PATH = '*/api/competition-results/:id';
const saved = (status: number) => () => HttpResponse.json(result(), { status });
const refused =
  (code: string, message: string, status = 400) =>
  () =>
    HttpResponse.json(errorBody(code, message), { status });

const field = (dialog: HTMLElement, label: string) => within(dialog).getByLabelText(label);
const missing = (dialog: HTMLElement, label: string) => within(dialog).queryByLabelText(label);
const select = (user: UserEvent, dialog: HTMLElement, label: string, option: string) =>
  user.selectOptions(field(dialog, label), option);
const type = async (user: UserEvent, dialog: HTMLElement, label: string, text: string) => {
  await user.clear(field(dialog, label));
  await user.type(field(dialog, label), text);
};
const save = (user: UserEvent, dialog: HTMLElement) =>
  user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

async function choose(user: UserEvent, dialog: HTMLElement, discipline: string) {
  await select(user, dialog, 'Atleta', 'Ana Lima');
  await select(user, dialog, 'Prova', discipline);
  await select(user, dialog, 'Fase', 'Final');
}

describe('a new result', () => {
  it('sends the data of the sheet, with mark and wind as typed', async () => {
    const calls: unknown[] = [];
    const { user, dialog } = await openNewResult();
    server.use(
      http.post(RESULTS_PATH, async ({ request, params }) => {
        calls.push([params.id, await request.json()]);
        return HttpResponse.json(result(), { status: 201 });
      }),
    );
    await choose(user, dialog, '100 m');
    await type(user, dialog, 'Marca', '12,34');
    await type(user, dialog, 'Colocação', '2');
    await type(user, dialog, 'Série', '3');
    await type(user, dialog, 'Raia', '4');
    await type(user, dialog, 'Número de peito', '127');
    await type(user, dialog, 'Vento (m/s)', '+1,8');
    await select(user, dialog, 'Cronometragem', 'Eletrônica');
    await select(user, dialog, 'Classificação', 'Classificado por colocação (Q)');
    await type(user, dialog, 'Observações', 'Largada refeita');
    await save(user, dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls).toEqual([
      [
        participationOf(ANA),
        {
          disciplineId: SPRINT.id,
          phase: 'final',
          status: 'ok',
          mark: '12,34',
          position: 2,
          heatNumber: 3,
          lane: 4,
          bib: '127',
          wind: '+1,8',
          timing: 'electronic',
          qualification: 'by_place',
          notes: 'Largada refeita',
          resultDate: '2026-12-07',
        },
      ],
    ]);
  });

  it('shows the new row after saving', async () => {
    let rows: CompetitionResult[] = [];
    const { user, dialog } = await openNewResult();
    server.use(
      http.get('*/api/events/:id/results', () => HttpResponse.json({ results: rows })),
      http.post(RESULTS_PATH, () => {
        rows = [result()];
        return HttpResponse.json(rows[0], { status: 201 });
      }),
    );
    await choose(user, dialog, '100 m');
    await type(user, dialog, 'Marca', '12,50');
    await save(user, dialog);
    expect(await screen.findByRole('listitem', { name: 'Ana Lima' })).toBeVisible();
  });

  it('lists the athletes by name', async () => {
    const { dialog } = await openNewResult([listRow(BRUNO), listRow(ANA)]);
    const options = within(field(dialog, 'Atleta')).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      'Escolha o atleta',
      'Ana Lima',
      'Bruno Souza',
    ]);
  });

  it('pre-fills the discipline the athlete is entered in and has no result yet', async () => {
    const { user, dialog } = await openNewResult(
      [
        listRow(ANA, {
          disciplines: [
            { id: SPRINT.id, name: SPRINT.name },
            { id: MIDDLE.id, name: MIDDLE.name },
          ],
        }),
      ],
      [result()],
    );
    await select(user, dialog, 'Atleta', 'Ana Lima');
    expect(field(dialog, 'Prova')).toHaveValue(MIDDLE.id);
  });

  it('asks for athlete, discipline and phase before sending', async () => {
    const bodies = mockWrite('post', RESULTS_PATH, saved(201));
    const { user, dialog } = await openNewResult();
    await save(user, dialog);
    expect(within(dialog).getByText('Escolha o atleta.')).toBeVisible();
    expect(within(dialog).getByText('Escolha a prova.')).toBeVisible();
    expect(within(dialog).getByText('Escolha a fase.')).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  it.each([
    ['Colocação', '1000', 'Informe um número de 1 a 999.'],
    ['Série', '0', 'Informe um número de 1 a 99.'],
    ['Raia', '21', 'Informe um número de 1 a 20.'],
    ['Pontos (provas combinadas)', '1,5', 'Informe um número de 0 a 99999.'],
  ])('refuses %s "%s" before sending', async (label, text, message) => {
    const bodies = mockWrite('post', RESULTS_PATH, saved(201));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, '100 m');
    await type(user, dialog, label, text);
    await save(user, dialog);
    expect(within(dialog).getByText(message)).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  it('shows the wind only for a discipline that measures it', async () => {
    const bodies = mockWrite('post', RESULTS_PATH, saved(201));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, '100 m');
    await type(user, dialog, 'Vento (m/s)', '+1,0');
    await select(user, dialog, 'Prova', '800 m');
    expect(missing(dialog, 'Vento (m/s)')).toBeNull();
    await type(user, dialog, 'Marca', '2:10');
    await save(user, dialog);
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).not.toHaveProperty('wind');
  });

  it('drops the mark when the status is not ok', async () => {
    const bodies = mockWrite('post', RESULTS_PATH, saved(201));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, '100 m');
    await type(user, dialog, 'Marca', '12,34');
    await select(user, dialog, 'Situação', 'Não terminou');
    expect(missing(dialog, 'Marca')).toBeNull();
    await save(user, dialog);
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).not.toHaveProperty('mark');
    expect(bodies[0]).toMatchObject({ status: 'dnf' });
  });

  it('asks the rule only for a disqualification', async () => {
    const bodies = mockWrite('post', RESULTS_PATH, saved(201));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, '100 m');
    expect(missing(dialog, 'Regra da desclassificação')).toBeNull();
    await select(user, dialog, 'Situação', 'Desclassificado');
    await type(user, dialog, 'Regra da desclassificação', 'TR16.8');
    await save(user, dialog);
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ status: 'dq', dqRule: 'TR16.8' });
  });

  it('sends another category only when one is chosen', async () => {
    const bodies = mockWrite('post', RESULTS_PATH, saved(201));
    const { user, dialog } = await openNewResult();
    expect(field(dialog, 'Categoria')).toHaveDisplayValue('Categoria do atleta no ano');
    await choose(user, dialog, '100 m');
    await select(user, dialog, 'Categoria', 'Sub-16');
    await type(user, dialog, 'Marca', '12,34');
    await save(user, dialog);
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ categoryId: CATEGORY_16 });
  });

  it.each([
    ['100 m', 'text', 'Tempo, por exemplo 12"34 ou 1:05,30.'],
    ['Salto em distância', 'decimal', 'Distância em metros, por exemplo 5,20.'],
    ['Salto em altura', 'decimal', 'Altura em metros, por exemplo 1,45.'],
    ['Tetratlo', 'numeric', 'Total de pontos, por exemplo 2350.'],
  ])('gives %s the keyboard "%s" and a hint', async (discipline, inputMode, hint) => {
    const { user, dialog } = await openNewResult();
    await select(user, dialog, 'Prova', discipline);
    expect(field(dialog, 'Marca')).toHaveAttribute('inputmode', inputMode);
    expect(field(dialog, 'Marca')).toHaveAccessibleDescription(hint);
  });

  it('asks the timing only for a race', async () => {
    const { user, dialog } = await openNewResult();
    await select(user, dialog, 'Prova', LONG_JUMP.name);
    expect(missing(dialog, 'Cronometragem')).toBeNull();
    await select(user, dialog, 'Prova', SPRINT.name);
    expect(field(dialog, 'Cronometragem')).toBeVisible();
  });

  it('does not send the timing chosen before the discipline stopped being a race', async () => {
    const bodies = mockWrite('post', RESULTS_PATH, saved(201));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, SPRINT.name);
    await select(user, dialog, 'Cronometragem', 'Manual');
    await select(user, dialog, 'Prova', LONG_JUMP.name);
    await type(user, dialog, 'Marca', '5,20');
    await save(user, dialog);
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).not.toHaveProperty('timing');
  });

  it('does not ask points of a combined discipline, whose mark is the points', async () => {
    const { user, dialog } = await openNewResult();
    await select(user, dialog, 'Prova', COMBINED.name);
    expect(missing(dialog, 'Pontos (provas combinadas)')).toBeNull();
  });

  it('shows invalid_mark under the mark and keeps what was typed', async () => {
    mockWrite('post', RESULTS_PATH, refused('invalid_mark', 'Marca inválida para esta prova.'));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, '100 m');
    await type(user, dialog, 'Marca', 'doze');
    await save(user, dialog);
    await waitFor(() =>
      expect(field(dialog, 'Marca')).toHaveAccessibleDescription(
        /Marca inválida para esta prova\./,
      ),
    );
    expect(field(dialog, 'Marca')).toHaveAttribute('aria-invalid', 'true');
    expect(field(dialog, 'Marca')).toHaveValue('doze');
  });

  it('shows invalid_wind under the wind', async () => {
    const message = 'Vento inválido, ou a prova não mede vento.';
    mockWrite('post', RESULTS_PATH, refused('invalid_wind', message));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, '100 m');
    await type(user, dialog, 'Vento (m/s)', '12');
    await save(user, dialog);
    await waitFor(() =>
      expect(field(dialog, 'Vento (m/s)')).toHaveAccessibleDescription(
        new RegExp(message.replace(/\./g, '\\.')),
      ),
    );
  });

  it.each([
    ['validation_failed', 400],
    ['result_status_conflict', 400],
    ['discipline_not_found', 400],
    ['category_not_found', 400],
    ['result_staff_entered', 403],
    ['forbidden', 403],
    ['event_not_found', 404],
    ['participation_not_found', 404],
    ['result_not_found', 404],
    ['result_exists', 409],
    ['event_not_started', 409],
    ['event_cancelled', 409],
    ['discipline_inactive', 409],
  ])('shows the message of %s', async (code, status) => {
    mockWrite('post', RESULTS_PATH, refused(code, `Mensagem de ${code}.`, status));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, '100 m');
    await save(user, dialog);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(`Mensagem de ${code}.`);
  });

  it('never shows the text of an unexpected error', async () => {
    mockWrite('post', RESULTS_PATH, refused('internal_error', 'stack trace', 500));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, '100 m');
    await save(user, dialog);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Não foi possível salvar o resultado. Tente novamente.',
    );
  });
});

describe('the date of the result', () => {
  const DATE = 'Data da prova';
  const pickDay = (dialog: HTMLElement, day: string) =>
    fireEvent.change(field(dialog, DATE), { target: { value: day } });

  it('starts on the first day of the event, within the days of the event', async () => {
    const { dialog } = await openNewResult();
    expect(field(dialog, DATE)).toHaveAttribute('type', 'date');
    expect(field(dialog, DATE)).toHaveValue('2026-12-07');
    expect(field(dialog, DATE)).toHaveAttribute('min', '2026-12-07');
    expect(field(dialog, DATE)).toHaveAttribute('max', '2026-12-09');
  });

  it('sends the first day when it was not touched', async () => {
    const bodies = mockWrite('post', RESULTS_PATH, saved(201));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, '100 m');
    await save(user, dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodies).toEqual([expect.objectContaining({ resultDate: '2026-12-07' })]);
  });

  it('sends the day chosen', async () => {
    const bodies = mockWrite('post', RESULTS_PATH, saved(201));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, '100 m');
    pickDay(dialog, '2026-12-09');
    await save(user, dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodies).toEqual([expect.objectContaining({ resultDate: '2026-12-09' })]);
  });

  it('is shown for a one-day event, with that day as the only one', async () => {
    const bodies = mockWrite('post', RESULTS_PATH, saved(201));
    const { user, dialog } = await openNewResult([listRow(ANA)], [], startedOneDay);
    expect(field(dialog, DATE)).toHaveValue('2026-12-07');
    expect(field(dialog, DATE)).toHaveAttribute('min', '2026-12-07');
    expect(field(dialog, DATE)).toHaveAttribute('max', '2026-12-07');
    await choose(user, dialog, '100 m');
    await save(user, dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodies).toEqual([expect.objectContaining({ resultDate: '2026-12-07' })]);
  });

  it('asks for a day before sending', async () => {
    const bodies = mockWrite('post', RESULTS_PATH, saved(201));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, '100 m');
    pickDay(dialog, '');
    await save(user, dialog);
    expect(field(dialog, DATE)).toHaveAccessibleDescription('Informe a data da prova.');
    expect(field(dialog, DATE)).toHaveAttribute('aria-invalid', 'true');
    expect(bodies).toHaveLength(0);
  });

  it('shows result_date_out_of_event under the field and keeps the day', async () => {
    const message = 'A data da prova deve ser um dia do evento.';
    mockWrite('post', RESULTS_PATH, refused('result_date_out_of_event', message));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, '100 m');
    pickDay(dialog, '2026-12-20');
    await save(user, dialog);
    await waitFor(() => expect(field(dialog, DATE)).toHaveAccessibleDescription(message));
    expect(field(dialog, DATE)).toHaveAttribute('aria-invalid', 'true');
    expect(field(dialog, DATE)).toHaveValue('2026-12-20');
    // Shown once, under the field.
    expect(within(dialog).getAllByText(message)).toHaveLength(1);
  });

  it('shows the stored day when editing, and sends nothing for it when unchanged', async () => {
    const bodies = mockWrite('patch', RESULT_PATH, saved(200));
    const { user, dialog } = await openEditResult(result({ resultDate: '2026-12-08' }));
    expect(field(dialog, DATE)).toHaveValue('2026-12-08');
    await type(user, dialog, 'Colocação', '2');
    await save(user, dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodies).toEqual([{ position: 2 }]);
  });

  it('sends only the day when only the day changed', async () => {
    const bodies = mockWrite('patch', RESULT_PATH, saved(200));
    const { user, dialog } = await openEditResult(result({ resultDate: '2026-12-08' }));
    pickDay(dialog, '2026-12-09');
    await save(user, dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodies).toEqual([{ resultDate: '2026-12-09' }]);
  });
});

describe('the attempts of a field event', () => {
  const add = (user: UserEvent, dialog: HTMLElement) =>
    user.click(within(dialog).getByRole('button', { name: 'Adicionar tentativa' }));

  it('are offered only for field events', async () => {
    const { user, dialog } = await openNewResult();
    for (const [discipline, offered] of [
      [SPRINT.name, false],
      [COMBINED.name, false],
      [LONG_JUMP.name, true],
      [HIGH_JUMP.name, true],
    ] as const) {
      await select(user, dialog, 'Prova', discipline);
      expect(within(dialog).queryByRole('group', { name: 'Tentativas' }) !== null).toBe(offered);
    }
  });

  it('record mark, foul or pass, with the wind of each when measured, up to six', async () => {
    const bodies = mockWrite('post', RESULTS_PATH, saved(201));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, LONG_JUMP.name);
    await type(user, dialog, 'Marca', '5,20');
    await add(user, dialog);
    await type(user, dialog, 'Marca da tentativa 1', '5,20');
    await type(user, dialog, 'Vento da tentativa 1', '+0,4');
    await add(user, dialog);
    await select(user, dialog, 'Tentativa 2', 'Nulo');
    expect(missing(dialog, 'Marca da tentativa 2')).toBeNull();
    await add(user, dialog);
    await select(user, dialog, 'Tentativa 3', 'Passou');
    for (let i = 0; i < 3; i += 1) await add(user, dialog);
    expect(within(dialog).queryByRole('button', { name: 'Adicionar tentativa' })).toBeNull();
    for (const n of [6, 5, 4]) {
      await user.click(within(dialog).getByRole('button', { name: `Remover tentativa ${n}` }));
    }
    await save(user, dialog);
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      attempts: [
        { outcome: 'mark', mark: '5,20', wind: '+0,4' },
        { outcome: 'foul' },
        { outcome: 'pass' },
      ],
    });
  });

  it('of a vertical jump record the height and the sequence', async () => {
    const bodies = mockWrite('post', RESULTS_PATH, saved(201));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, HIGH_JUMP.name);
    await type(user, dialog, 'Marca', '1,45');
    await add(user, dialog);
    await type(user, dialog, 'Altura da tentativa 1', '1,45');
    await type(user, dialog, 'Sequência da tentativa 1', 'xo');
    await save(user, dialog);
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ attempts: [{ height: '1,45', sequence: 'XO' }] });
  });

  it('are checked before sending', async () => {
    const bodies = mockWrite('post', RESULTS_PATH, saved(201));
    const { user, dialog } = await openNewResult();
    await choose(user, dialog, LONG_JUMP.name);
    await add(user, dialog);
    await type(user, dialog, 'Marca da tentativa 1', 'abc');
    await type(user, dialog, 'Vento da tentativa 1', '99');
    await save(user, dialog);
    expect(within(dialog).getByText('Marca inválida.')).toBeVisible();
    expect(within(dialog).getByText('Vento inválido.')).toBeVisible();
    await select(user, dialog, 'Prova', HIGH_JUMP.name);
    await add(user, dialog);
    await type(user, dialog, 'Altura da tentativa 1', '1,45');
    await type(user, dialog, 'Sequência da tentativa 1', 'ABC');
    await save(user, dialog);
    expect(within(dialog).getByText('Use até 3 de O, X ou –.')).toBeVisible();
    expect(bodies).toHaveLength(0);
  });
});

describe('editing a result', () => {
  it('starts from the stored row and sends only what changed', async () => {
    const bodies = mockWrite('patch', RESULT_PATH, saved(200));
    const { user, dialog } = await openEditResult(
      result({ mark: '12.34', wind: -0.4, position: 3, attempts: null }),
    );
    expect(field(dialog, 'Marca')).toHaveValue('12.34');
    expect(field(dialog, 'Vento (m/s)')).toHaveValue('-0,4');
    expect(field(dialog, 'Categoria')).toHaveDisplayValue('Sub-14');
    await type(user, dialog, 'Colocação', '1');
    await save(user, dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodies).toEqual([{ position: 1 }]);
  });

  it('shows the changed row after saving', async () => {
    let rows = [result()];
    const { user, dialog } = await openEditResult(result());
    server.use(
      http.get('*/api/events/:id/results', () => HttpResponse.json({ results: rows })),
      http.patch(RESULT_PATH, () => {
        rows = [result({ position: 7 })];
        return HttpResponse.json(rows[0]);
      }),
    );
    await type(user, dialog, 'Colocação', '7');
    await save(user, dialog);
    expect(await screen.findByText('7º')).toBeVisible();
  });

  it('sends nothing when nothing changed', async () => {
    const bodies = mockWrite('patch', RESULT_PATH, saved(200));
    const { user, dialog } = await openEditResult(result());
    await save(user, dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodies).toHaveLength(0);
  });

  it('clears the mark when the status leaves ok', async () => {
    const bodies = mockWrite('patch', RESULT_PATH, saved(200));
    const { user, dialog } = await openEditResult(result());
    await select(user, dialog, 'Situação', 'Não iniciou');
    await save(user, dialog);
    await waitFor(() => expect(bodies).toEqual([{ status: 'dns', mark: null }]));
  });

  it('clears the rule when the status leaves dq', async () => {
    const bodies = mockWrite('patch', RESULT_PATH, saved(200));
    const { user, dialog } = await openEditResult(
      result({ status: 'dq', dqRule: 'TR16.8', mark: null, markValue: null }),
    );
    await select(user, dialog, 'Situação', 'Não terminou');
    await save(user, dialog);
    await waitFor(() => expect(bodies).toEqual([{ status: 'dnf', dqRule: null }]));
  });

  it('clears the wind when the discipline changes to one without it', async () => {
    const bodies = mockWrite('patch', RESULT_PATH, saved(200));
    const { user, dialog } = await openEditResult(result({ wind: 1.2 }));
    await select(user, dialog, 'Prova', MIDDLE.name);
    await save(user, dialog);
    await waitFor(() => expect(bodies).toEqual([{ disciplineId: MIDDLE.id, wind: null }]));
  });

  it('clears timing and attempts that the new discipline does not have', async () => {
    const bodies = mockWrite('patch', RESULT_PATH, saved(200));
    const { user, dialog } = await openEditResult(
      result({
        discipline: { id: LONG_JUMP.id, name: LONG_JUMP.name, measurement: 'distance' },
        mark: '5,20',
        attempts: [{ mark: '5,20', outcome: 'mark' }],
      }),
    );
    await select(user, dialog, 'Prova', MIDDLE.name);
    await type(user, dialog, 'Marca', '2:10');
    await save(user, dialog);
    await waitFor(() =>
      expect(bodies).toEqual([{ disciplineId: MIDDLE.id, mark: '2:10', attempts: null }]),
    );
  });

  it('clears an optional field that was emptied', async () => {
    const bodies = mockWrite('patch', RESULT_PATH, saved(200));
    const { user, dialog } = await openEditResult(result({ bib: '127', lane: 4 }));
    await user.clear(field(dialog, 'Número de peito'));
    await user.clear(field(dialog, 'Raia'));
    await select(user, dialog, 'Categoria', 'Sem categoria');
    await save(user, dialog);
    await waitFor(() => expect(bodies).toEqual([{ lane: null, bib: null, categoryId: null }]));
  });

  it('keeps a deactivated discipline and category of the row', async () => {
    const { dialog } = await openEditResult(
      result({
        discipline: { id: 'old-discipline', name: '75 m', measurement: 'time' },
        category: { id: 'old-category', name: 'Mirim' },
        wind: 0.5,
      }),
    );
    expect(field(dialog, 'Prova')).toHaveDisplayValue('75 m');
    expect(field(dialog, 'Categoria')).toHaveDisplayValue('Mirim');
    // The catalog no longer says whether it measures wind: a stored one stays editable.
    expect(field(dialog, 'Vento (m/s)')).toHaveValue('+0,5');
  });

  it('keeps the wind of the attempts of a deactivated discipline', async () => {
    const bodies = mockWrite('patch', RESULT_PATH, saved(200));
    const { user, dialog } = await openEditResult(
      result({
        discipline: { id: 'old-jump', name: 'Salto antigo', measurement: 'distance' },
        mark: '4,10',
        attempts: [{ outcome: 'mark', mark: '4,10', wind: '+0,4' }],
      }),
    );
    await type(user, dialog, 'Colocação', '1');
    await save(user, dialog);
    await waitFor(() => expect(bodies).toEqual([{ position: 1 }]));
  });

  it('shows why the change was refused', async () => {
    const message = 'Já existe um resultado desta prova nesta fase.';
    mockWrite('patch', RESULT_PATH, refused('result_exists', message, 409));
    const { user, dialog } = await openEditResult(result());
    await select(user, dialog, 'Fase', 'Semifinal');
    await save(user, dialog);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
  });
});

describe('what the form offers', () => {
  it('leaves deactivated disciplines out of a new result', async () => {
    mockResults(() => []);
    mockDisciplines([SPRINT, { ...MIDDLE, active: false }]);
    mockParticipantList(() => [listRow(ANA)]);
    const { user } = await openResults();
    await user.click(await screen.findByRole('button', { name: 'Lançar resultado' }));
    const dialog = await screen.findByRole('dialog');
    const options = within(await within(dialog).findByLabelText('Prova')).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Escolha a prova', '100 m']);
  });

  it('forgets the attempts when the kind of discipline changes', async () => {
    const { user, dialog } = await openNewResult();
    await select(user, dialog, 'Prova', LONG_JUMP.name);
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar tentativa' }));
    await select(user, dialog, 'Prova', HIGH_JUMP.name);
    expect(missing(dialog, 'Altura da tentativa 1')).toBeNull();
  });

  it('says there is nobody to record a result for', async () => {
    mockResults(() => []);
    mockDisciplines();
    mockParticipantList(() => []);
    const { user } = await openResults({ coach: true });
    await user.click(await screen.findByRole('button', { name: 'Lançar resultado' }));
    expect(
      await screen.findByText('Nenhum atleta neste evento ainda. Convoque na aba "Participantes".'),
    ).toBeVisible();
  });

  it('can load the form again after a failure', async () => {
    mockResults(() => []);
    mockParticipantList(() => [listRow(ANA)]);
    server.use(
      http.get('*/api/catalogs/disciplines', () => new HttpResponse(null, { status: 500 })),
    );
    const { user } = await openResults({ coach: true });
    await user.click(await screen.findByRole('button', { name: 'Lançar resultado' }));
    const dialog = await screen.findByRole('dialog');
    const retry = await within(dialog).findByRole('button', { name: 'Tentar novamente' });
    mockDisciplines();
    await user.click(retry);
    expect(await within(dialog).findByLabelText('Fase')).toBeVisible();
  });
});

import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { ATHLETE_ID, guardianUser, selfUser } from '@/features/athletes/test-fixtures';
import { LONG_JUMP, MIDDLE, SPRINT } from '@/features/events/result-fixtures';
import { coachUser, errorBody } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { mockMarks, mockMarkWrite, of, openMarks, recordMark, records } from './test-fixtures';
import { pick } from '@/test/select';

const region = (name: string) => screen.findByRole('region', { name });
const MY_AREA = `/minha-area/${ATHLETE_ID}`;

describe('Marcas tab', () => {
  it('shows the fastest speed and the mark it came from', async () => {
    mockMarks();
    await openMarks();
    const speed = await region('Velocidade mais rápida');
    expect(await within(speed).findByText('27,5 km/h')).toBeVisible();
    expect(within(speed).getByText('100 m em 13"10')).toBeVisible();
  });

  it('is in Minha área for a guardian, and reads only that athlete', async () => {
    const urls = mockMarks();
    await openMarks(guardianUser, MY_AREA);
    await region('Velocidade mais rápida');
    await screen.findByRole('button', { name: 'Adicionar marca' });
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) expect(url.pathname).toContain(`/athletes/${ATHLETE_ID}/`);
  });

  it('shows the highlighted records, with the ones without a mark', async () => {
    mockMarks();
    await openMarks();
    const highlights = await region('Destaques');
    const items = await within(highlights).findAllByRole('listitem');
    expect(items[0]).toHaveTextContent('100 m');
    expect(items[0]).toHaveTextContent('Competição: Copa Rio Verde');
    expect(items[1]).toHaveTextContent('800 m');
    expect(items[1]).toHaveTextContent('Sem marca');
  });

  it('labels hand-timed marks and shows the wind with no warning', async () => {
    mockMarks({
      record: () =>
        records({
          records: [
            {
              discipline: of(SPRINT),
              record: recordMark({
                source: 'training',
                origin: 'training',
                title: 'Tiros',
                timing: 'manual',
                wind: 4.5,
                corrected: true,
              }),
            },
            {
              discipline: of(LONG_JUMP),
              record: recordMark({
                source: 'personal_mark',
                value: 5200,
                title: null,
                timing: 'manual',
                enteredAs: 'family',
              }),
            },
          ],
        }),
    });
    await openMarks();
    const all = await region('Todos os recordes');
    const [sprint, jump] = await within(all).findAllByRole('listitem');
    expect(sprint).toHaveTextContent('Treino: Tiros');
    expect(sprint).toHaveTextContent('Manual');
    expect(sprint).toHaveTextContent('Vento: +4,5 m/s');
    expect(sprint).toHaveTextContent('Corrigida pela equipe');
    expect(document.body).not.toHaveTextContent(/acima do (permitido|limite)|vento irregular/i);
    // A jump is not timed.
    expect(jump).toHaveTextContent('5,20 m');
    expect(jump).toHaveTextContent('Informada pelo atleta');
    expect(jump).not.toHaveTextContent('Manual');
  });

  it('asks only for competitions with "Só competições"', async () => {
    const user = userEvent.setup();
    const urls = mockMarks();
    await openMarks();
    await region('Velocidade mais rápida');
    urls.length = 0;
    await user.click(screen.getByRole('checkbox', { name: 'Só competições' }));
    await screen.findByText('27,5 km/h');
    const asked = urls.filter((url) => url.searchParams.get('origin') === 'competition');
    expect(asked.some((url) => url.pathname.endsWith('/records'))).toBe(true);
    expect(asked.some((url) => url.pathname.endsWith('/marks'))).toBe(true);
  });

  it('has empty states', async () => {
    mockMarks({
      record: () => records({ speed: null, highlights: [], records: [] }),
      marks: () => [],
    });
    await openMarks();
    expect(
      await screen.findByText('Ainda não há marcas de corrida para calcular a velocidade.'),
    ).toBeVisible();
    expect(screen.getByText('Nenhum recorde ainda.')).toBeVisible();
    expect(await screen.findByText('Nenhuma marca registrada ainda.')).toBeVisible();
  });

  it('can retry after an error', async () => {
    const user = userEvent.setup();
    mockMarks();
    server.use(
      http.get(
        '*/api/athletes/:id/records',
        () => HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
        { once: true },
      ),
    );
    await openMarks();
    expect(await screen.findByText('Não foi possível carregar os recordes.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await region('Velocidade mais rápida')).toBeVisible();
  });
});

describe('Escolher destaques', () => {
  it('saves the chosen disciplines in order', async () => {
    const user = userEvent.setup();
    mockMarks();
    const calls = mockMarkWrite('put', '*/api/athletes/:id/record-highlights', () =>
      HttpResponse.json({ disciplineIds: [] }),
    );
    await openMarks(selfUser, MY_AREA);
    await user.click(await screen.findByRole('button', { name: 'Escolher destaques' }));
    const dialog = await screen.findByRole('dialog', { name: 'Escolher destaques' });
    await pick(user, await within(dialog).findByLabelText('Adicionar prova'), LONG_JUMP.id);
    await user.click(within(dialog).getByRole('button', { name: 'Subir Salto em distância' }));
    await user.click(within(dialog).getByRole('button', { name: 'Remover 100 m' }));
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({ disciplineIds: [LONG_JUMP.id, MIDDLE.id] });
  });

  it('stops at 8 disciplines', async () => {
    const user = userEvent.setup();
    const eight = Array.from({ length: 8 }, (_, index) => ({
      discipline: { id: `e${index}`, name: `Prova ${index}`, measurement: 'time' as const },
      record: null,
    }));
    mockMarks({ record: () => records({ highlights: eight }) });
    await openMarks();
    await user.click(await screen.findByRole('button', { name: 'Escolher destaques' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Você já escolheu 8 provas.')).toBeVisible();
    expect(within(dialog).queryByLabelText('Adicionar prova')).not.toBeInTheDocument();
  });

  it('is not offered to a coach', async () => {
    mockMarks();
    await openMarks(coachUser);
    await region('Destaques');
    await screen.findByText('27,5 km/h');
    expect(screen.queryByRole('button', { name: 'Escolher destaques' })).not.toBeInTheDocument();
  });

  it('does not save the default highlights as a choice when nothing changed', async () => {
    const user = userEvent.setup();
    mockMarks();
    const calls = mockMarkWrite('put', '*/api/athletes/:id/record-highlights');
    await openMarks();
    await user.click(await screen.findByRole('button', { name: 'Escolher destaques' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('button', { name: 'Salvar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });
});

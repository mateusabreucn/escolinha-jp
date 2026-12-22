import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { MODALITY, managementUser, mockModalities, summary } from './test-fixtures';

function mockList(
  answer: (url: URL) => { enrollments: unknown[]; total?: number } = () => ({ enrollments: [] }),
) {
  const urls: URL[] = [];
  server.use(
    http.get('*/api/enrollments', ({ request }) => {
      const url = new URL(request.url);
      urls.push(url);
      const body = answer(url);
      return HttpResponse.json({
        page: Number(url.searchParams.get('page') ?? 1),
        pageSize: 25,
        total: body.total ?? body.enrollments.length,
        enrollments: body.enrollments,
      });
    }),
  );
  return urls;
}

beforeEach(() => {
  mockSession(managementUser);
  mockModalities();
});

describe('Enrollment queue', () => {
  it('lists the pending enrollments first, with protocol, date and a link to the detail', async () => {
    const urls = mockList(() => ({ enrollments: [summary()] }));
    renderRoutes('/inscricoes');

    const card = await screen.findByRole('listitem', { name: 'Maria Souza' });
    expect(within(card).getByText('INS-2026-0001')).toBeInTheDocument();
    expect(within(card).getByText('20/11/2026')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: /Maria Souza/ })).toHaveAttribute(
      'href',
      '/inscricoes/enr-1',
    );
    expect(screen.getByRole('tab', { name: 'Pendentes' })).toHaveAttribute('aria-selected', 'true');
    expect(urls[0]?.searchParams.get('status')).toBe('pending');
  });

  it('shows the modality names of each card, from the catalog', async () => {
    mockList(() => ({
      enrollments: [
        summary({ modalityIds: [MODALITY.m100, MODALITY.jump] }),
        summary({ id: 'enr-2', athleteName: 'Pedro Lima', modalityIds: [] }),
      ],
    }));
    renderRoutes('/inscricoes');

    const card = await screen.findByRole('listitem', { name: 'Maria Souza' });
    expect(await within(card).findByText('100 m, Salto em distância')).toBeInTheDocument();
    const other = screen.getByRole('listitem', { name: 'Pedro Lima' });
    expect(within(other).getByText('Sem modalidade escolhida')).toBeInTheDocument();
  });

  it('queries the status of each tab', async () => {
    const user = userEvent.setup();
    const urls = mockList();
    renderRoutes('/inscricoes');
    await screen.findByText('Nenhuma inscrição pendente.');

    await user.click(screen.getByRole('tab', { name: 'Em análise' }));
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('status')).toBe('in_review'));
    await user.click(screen.getByRole('tab', { name: 'Aprovadas' }));
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('status')).toBe('approved'));
    await user.click(screen.getByRole('tab', { name: 'Recusadas' }));
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('status')).toBe('rejected'));
    expect(screen.getByRole('tab', { name: 'Recusadas' })).toHaveAttribute('aria-selected', 'true');
  });

  it('searches by name, CPF or protocol and goes back to the first page', async () => {
    const user = userEvent.setup();
    const urls = mockList(() => ({ enrollments: [summary()], total: 60 }));
    renderRoutes('/inscricoes');
    await screen.findByRole('listitem', { name: 'Maria Souza' });

    await user.click(screen.getByRole('button', { name: 'Próxima' }));
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('page')).toBe('2'));

    await user.type(screen.getByLabelText('Buscar por nome, CPF ou protocolo'), 'INS-2026-0009');
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('search')).toBe('INS-2026-0009'));
    expect(urls.at(-1)?.searchParams.get('page')).toBe('1');
  });

  it('pages through the queue', async () => {
    const user = userEvent.setup();
    const urls = mockList(() => ({ enrollments: [summary()], total: 60 }));
    renderRoutes('/inscricoes');

    expect(await screen.findByText('Página 1 de 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Próxima' }));
    expect(await screen.findByText('Página 2 de 3')).toBeInTheDocument();
    expect(urls.at(-1)?.searchParams.get('page')).toBe('2');
  });

  it('flags a possible duplicate with a badge', async () => {
    mockList(() => ({
      enrollments: [
        summary({ id: 'a', athleteName: 'Ana Dupla', possibleDuplicate: true }),
        summary({ id: 'b', athleteName: 'Bia Única' }),
      ],
    }));
    renderRoutes('/inscricoes');

    const duplicate = await screen.findByRole('listitem', { name: 'Ana Dupla' });
    expect(within(duplicate).getByText('Possível duplicata')).toBeInTheDocument();
    const single = screen.getByRole('listitem', { name: 'Bia Única' });
    expect(within(single).queryByText('Possível duplicata')).not.toBeInTheDocument();
  });

  it('shows the status of each enrollment in pt-BR', async () => {
    const user = userEvent.setup();
    mockList((url) => ({
      enrollments:
        url.searchParams.get('status') === 'approved' ? [summary({ status: 'approved' })] : [],
    }));
    renderRoutes('/inscricoes');
    await user.click(await screen.findByRole('tab', { name: 'Aprovadas' }));

    const card = await screen.findByRole('listitem', { name: 'Maria Souza' });
    expect(within(card).getByText('Aprovada')).toBeInTheDocument();
  });

  it('says so when a tab has no enrollments, with a hint and no button to create one', async () => {
    mockList();
    renderRoutes('/inscricoes');
    expect(await screen.findByText('Nenhuma inscrição pendente.')).toBeInTheDocument();
    expect(screen.getByText(/Novas inscrições aparecem aqui/)).toBeVisible();
    expect(
      within(screen.getByRole('tabpanel', { name: 'Pendentes' })).queryByRole('button'),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();
  });

  it('says nothing matches the search and "Limpar filtros" clears it', async () => {
    const user = userEvent.setup();
    const urls = mockList();
    renderRoutes('/inscricoes');
    await screen.findByText('Nenhuma inscrição pendente.');
    const search = screen.getByLabelText('Buscar por nome, CPF ou protocolo');
    await user.type(search, 'zzz');
    expect(await screen.findByText('Nenhum resultado para os filtros aplicados.')).toBeVisible();
    expect(screen.queryByText('Nenhuma inscrição pendente.')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(search).toHaveValue('');
    expect(await screen.findByText('Nenhuma inscrição pendente.')).toBeVisible();
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('search')).toBeNull());
  });

  it('shows a loading state, then an error with a retry button', async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(
      http.get('*/api/enrollments', () =>
        fail
          ? HttpResponse.json(errorBody('internal_error', 'Erro interno'), { status: 500 })
          : HttpResponse.json({ page: 1, pageSize: 25, total: 0, enrollments: [] }),
      ),
    );
    renderRoutes('/inscricoes');
    expect(await screen.findByRole('status')).toHaveTextContent('Carregando…');

    expect(await screen.findByText('Não foi possível carregar as inscrições.')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Nenhuma inscrição pendente.')).toBeInTheDocument();
  });

  it('shows the no-permission state to a coach and never asks for the queue', async () => {
    mockSession(coachUser);
    const urls = mockList();
    renderRoutes('/inscricoes');

    expect(
      await screen.findByText('Você não tem permissão para ver esta página.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Pendentes' })).not.toBeInTheDocument();
    expect(urls).toHaveLength(0);
  });
});

import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { ATHLETE_ID, guardianUser } from '@/features/athletes/test-fixtures';
import { coachUser, errorBody } from '@/test/api-mocks';
import { inToasts } from '@/test/render-routes';
import { mockMarks, mockMarkWrite, openMarks, trainingEntry } from './test-fixtures';

const REVIEW = '*/api/feedback/:feedbackId/items/:itemId/sets/:setNumber/review';
const URL_PART =
  '/feedback/c1000000-0000-4000-8000-000000000001/items/c2000000-0000-4000-8000-000000000001/sets/2/review';

async function rows() {
  const section = await screen.findByRole('region', { name: 'Histórico por prova' });
  return within(section).findAllByRole('listitem');
}

const button = (item: HTMLElement, name: string) => within(item).queryByRole('button', { name });

describe('Staff review of a training mark', () => {
  it('excludes a mark with a reason and the value seen', async () => {
    const user = userEvent.setup();
    mockMarks({ marks: () => [trainingEntry({ canReview: true })] });
    const calls = mockMarkWrite('put', REVIEW, () => HttpResponse.json({}));
    await openMarks(coachUser);
    const [item] = await rows();
    expect(button(item!, 'Desfazer')).not.toBeInTheDocument();
    await user.click(button(item!, 'Não contar nos recordes')!);
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(within(dialog).getByText('Informe o motivo.')).toBeVisible();
    await user.type(within(dialog).getByLabelText('Motivo'), 'Largada antes');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.url).toContain(URL_PART);
    expect(calls[0]?.body).toEqual({
      action: 'exclude',
      reason: 'Largada antes',
      expectedValue: 13800,
    });
  });

  it('corrects a mark and shows a change made meanwhile', async () => {
    const user = userEvent.setup();
    mockMarks({ marks: () => [trainingEntry({ canReview: true })] });
    const message = 'O atleta alterou esta marca. Confira o novo valor e revise de novo.';
    const calls = mockMarkWrite('put', REVIEW, () =>
      HttpResponse.json(errorBody('training_mark_changed', message), { status: 409 }),
    );
    await openMarks();
    const [item] = await rows();
    await user.click(button(item!, 'Corrigir marca')!);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Marca corrigida'), '13,95');
    await user.type(within(dialog).getByLabelText('Motivo'), 'Cronômetro');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByText(message)).toBeVisible();
    expect(calls[0]?.body).toEqual({
      action: 'correct',
      mark: '13,95',
      reason: 'Cronômetro',
      expectedValue: 13800,
    });
  });

  it('shows corrected, excluded and lapsed reviews, and undoes one', async () => {
    const user = userEvent.setup();
    mockMarks({
      marks: () => [
        trainingEntry({
          canReview: true,
          reviewState: 'corrected',
          corrected: true,
          value: 13950,
          mark: '13,95',
          reason: 'Cronômetro',
        }),
        trainingEntry({
          canReview: true,
          setNumber: 3,
          reviewState: 'excluded',
          countsForRecords: false,
        }),
        trainingEntry({ canReview: true, setNumber: 4, reviewState: 'lapsed' }),
      ],
    });
    const calls = mockMarkWrite('delete', REVIEW);
    await openMarks();
    const [corrected, excluded, lapsed] = await rows();
    expect(corrected).toHaveTextContent('13"95');
    expect(corrected).toHaveTextContent('Corrigida pela equipe');
    expect(corrected).toHaveTextContent('Marcado pelo atleta: 13,80');
    expect(corrected).toHaveTextContent('Motivo: Cronômetro');
    expect(excluded).toHaveTextContent('Não conta nos recordes');
    expect(button(excluded!, 'Não contar nos recordes')).not.toBeInTheDocument();
    expect(lapsed).toHaveTextContent('Marca alterada pelo atleta depois da revisão');
    await user.click(button(excluded!, 'Desfazer')!);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.url).toContain('/sets/3/review');
  });

  it('says in a toast when undoing a review is refused', async () => {
    const user = userEvent.setup();
    mockMarks({
      marks: () => [
        trainingEntry({
          canReview: true,
          setNumber: 3,
          reviewState: 'excluded',
          countsForRecords: false,
        }),
      ],
    });
    mockMarkWrite('delete', REVIEW, () =>
      HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
    );
    await openMarks();
    const [item] = await rows();
    await user.click(button(item!, 'Desfazer')!);
    expect(await inToasts().findByRole('alert')).toHaveTextContent('Não foi possível');
  });

  it('shows an excluded mark to the family without actions', async () => {
    mockMarks({
      marks: () => [trainingEntry({ reviewState: 'excluded', countsForRecords: false })],
    });
    await openMarks(guardianUser, `/minha-area/${ATHLETE_ID}`);
    const [item] = await rows();
    expect(item).toHaveTextContent('Não conta nos recordes');
    expect(within(item!).queryByRole('button')).not.toBeInTheDocument();
  });
});

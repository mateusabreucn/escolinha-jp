import type { AthleteMarks } from '@escolinha/api-client';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { SPRINT } from '@/features/events/result-fixtures';
import { ProgressChart } from './progress-chart';
import { mockMarks, of, openMarks, seriesPoint } from './test-fixtures';

const SERIES: AthleteMarks['series'] = [
  seriesPoint({ date: '2026-03-10', value: 14200, mark: '14"20' }),
  seriesPoint({
    date: '2026-06-21',
    value: 13700,
    mark: '13"70',
    origin: 'competition',
    source: 'competition_result',
  }),
  seriesPoint({
    date: '2026-11-20',
    value: 13100,
    mark: '13"10',
    origin: 'competition',
    source: 'competition_result',
    record: true,
  }),
];

const draw = (series: AthleteMarks['series'] = SERIES) =>
  render(<ProgressChart discipline={of(SPRINT)} series={series} />);

const points = () => screen.getAllByTestId('chart-point');

describe('ProgressChart', () => {
  it('draws one point per day of the series, with a text summary for the chart', () => {
    draw();
    expect(points()).toHaveLength(3);
    const chart = screen.getByRole('img', { name: /Evolução em 100 m/ });
    expect(chart).toHaveAccessibleName(/3 pontos/);
    expect(chart).toHaveAccessibleName(/13"10/);
  });

  it('draws competition points differently from training points, by shape and not by colour', () => {
    draw();
    const [training, competition] = points();
    expect(training).toHaveAttribute('data-origin', 'training');
    expect(competition).toHaveAttribute('data-origin', 'competition');
    expect(training?.tagName).not.toBe(competition?.tagName);
    const legend = screen.getByRole('list', { name: 'Legenda do gráfico' });
    expect(within(legend).getByText('Treino')).toBeVisible();
    expect(within(legend).getByText('Competição')).toBeVisible();
    expect(within(legend).getByText('Recorde')).toBeVisible();
  });

  it('marks the record with a ring and a label', () => {
    draw();
    const marked = points().filter((point) => point.getAttribute('data-record') === 'true');
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveAttribute('data-date', '2026-11-20');
    expect(screen.getByTestId('chart-record-label')).toHaveTextContent('Recorde');
  });

  it('puts the better mark higher: a lower time is higher on the chart', () => {
    draw();
    const y = (date: string) =>
      Number(
        points()
          .find((p) => p.getAttribute('data-date') === date)
          ?.getAttribute('data-y'),
      );
    expect(y('2026-11-20')).toBeLessThan(y('2026-03-10'));
  });

  it('shows the same points in a table, in date order, with origin and record', async () => {
    const user = userEvent.setup();
    draw();
    await user.click(screen.getByText('Ver como tabela'));
    const table = screen.getByRole('table', { name: /Marcas em 100 m/ });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(points().length);
    const dates = points().map((p) => p.getAttribute('data-date'));
    expect(dates).toEqual(['2026-03-10', '2026-06-21', '2026-11-20']);
    expect(rows[0]).toHaveTextContent('10/03/2026');
    expect(rows[0]).toHaveTextContent('14"20');
    expect(rows[0]).toHaveTextContent('Treino');
    expect(rows[2]).toHaveTextContent('20/11/2026');
    expect(rows[2]).toHaveTextContent('13"10');
    expect(rows[2]).toHaveTextContent('Competição');
    expect(rows[2]).toHaveTextContent('Recorde');
    expect(rows[1]).not.toHaveTextContent('Recorde');
  });

  it('keeps the corrected label in the table', async () => {
    const user = userEvent.setup();
    draw([seriesPoint({ corrected: true }), seriesPoint({ date: '2026-11-01', record: true })]);
    await user.click(screen.getByText('Ver como tabela'));
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('Corrigida pela equipe');
    expect(rows[1]).not.toHaveTextContent('Corrigida pela equipe');
  });

  it('draws a single point', () => {
    draw([seriesPoint({ record: true })]);
    expect(points()).toHaveLength(1);
    expect(screen.getByRole('img', { name: /1 ponto\b/ })).toBeVisible();
  });

  it('has an empty state with no chart and no table', () => {
    draw([]);
    expect(screen.getByText('Sem marcas nos últimos 12 meses para esta prova.')).toBeVisible();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByText('Ver como tabela')).not.toBeInTheDocument();
  });
});

describe('Progress chart in the Marcas tab', () => {
  it('shows the chart of the chosen discipline with the series the API sent', async () => {
    mockMarks({ series: () => SERIES });
    await openMarks();
    const section = await screen.findByRole('region', { name: 'Evolução' });
    expect(await within(section).findByRole('img', { name: /Evolução em 100 m/ })).toBeVisible();
    expect(within(section).getAllByTestId('chart-point')).toHaveLength(3);
  });

  it('shows the empty state when the history has marks but none in the last 12 months', async () => {
    mockMarks({ series: () => [] });
    await openMarks();
    expect(
      await screen.findByText('Sem marcas nos últimos 12 meses para esta prova.'),
    ).toBeVisible();
  });
});

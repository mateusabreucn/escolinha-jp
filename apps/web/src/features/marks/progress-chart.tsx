import type { AthleteMarks, MarkDiscipline } from '@escolinha/api-client';
import { formatDay } from '@/lib/format-day';

type SeriesPoint = AthleteMarks['series'][number];

const EMPTY = 'Sem marcas nos últimos 12 meses para esta prova.';

const WIDTH = 320;
const HEIGHT = 190;
const PLOT = { left: 64, right: 304, top: 32, bottom: 150 };

const originLabel = (origin: SeriesPoint['origin']) =>
  origin === 'competition' ? 'Competição' : 'Treino';

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

type Placed = { point: SeriesPoint; x: number; y: number };

/**
 * Where each point goes. The better mark is always higher, so a lower time is drawn higher; the
 * date is on the x axis, to scale. One mark, or all on one day, sits in the middle.
 */
function place(points: readonly SeriesPoint[], lowerIsBetter: boolean): Placed[] {
  const values = points.map((p) => p.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const first = dayNumber(points[0]!.date);
  const span = dayNumber(points[points.length - 1]!.date) - first;
  return points.map((point) => {
    const across = span === 0 ? 0.5 : (dayNumber(point.date) - first) / span;
    const better = high === low ? 0.5 : (point.value - low) / (high - low);
    const up = lowerIsBetter ? 1 - better : better;
    return {
      point,
      x: PLOT.left + across * (PLOT.right - PLOT.left),
      y: PLOT.bottom - up * (PLOT.bottom - PLOT.top),
    };
  });
}

function summary(discipline: MarkDiscipline, points: readonly SeriesPoint[]): string {
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const record = points.find((p) => p.record);
  const count =
    points.length === 1
      ? `1 ponto em ${formatDay(first.date)}: ${first.mark}`
      : `${points.length} pontos entre ${formatDay(first.date)} e ${formatDay(last.date)}, de ${first.mark} a ${last.mark}`;
  const best = record ? ` Recorde: ${record.mark} em ${formatDay(record.date)}.` : '';
  return `Evolução em ${discipline.name}: ${count}.${best}`;
}

/** A training mark is a disc, a competition mark a diamond: the shape tells them apart. */
function Marker({ placed }: { placed: Placed }) {
  const { point, x, y } = placed;
  const shared = {
    'data-testid': 'chart-point',
    'data-origin': point.origin,
    'data-record': String(point.record),
    'data-date': point.date,
    'data-y': y.toFixed(1),
  };
  const record = point.record && (
    <>
      <circle cx={x} cy={y} r={11} className="fill-none stroke-foreground" strokeWidth={2} />
      <text
        data-testid="chart-record-label"
        x={x}
        y={y - 16}
        textAnchor={x > WIDTH / 2 ? 'end' : 'start'}
        className="fill-foreground text-xs font-semibold"
      >
        Recorde
      </text>
    </>
  );
  return (
    <g>
      {record}
      {point.origin === 'competition' ? (
        <rect
          {...shared}
          x={x - 6}
          y={y - 6}
          width={12}
          height={12}
          transform={`rotate(45 ${x} ${y})`}
          className="fill-chart-competition stroke-foreground"
          strokeWidth={2}
        />
      ) : (
        <circle
          {...shared}
          cx={x}
          cy={y}
          r={5}
          className="fill-chart-training stroke-chart-training"
        />
      )}
    </g>
  );
}

function Legend() {
  return (
    <ul aria-label="Legenda do gráfico" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      <li className="flex min-h-6 items-center gap-2">
        <svg aria-hidden="true" width={14} height={14} viewBox="0 0 14 14">
          <circle cx={7} cy={7} r={5} className="fill-chart-training" />
        </svg>
        <span>Treino</span>
      </li>
      <li className="flex min-h-6 items-center gap-2">
        <svg aria-hidden="true" width={14} height={14} viewBox="0 0 14 14">
          <rect
            x={3}
            y={3}
            width={8}
            height={8}
            transform="rotate(45 7 7)"
            className="fill-chart-competition stroke-foreground"
            strokeWidth={1.5}
          />
        </svg>
        <span>Competição</span>
      </li>
      <li className="flex min-h-6 items-center gap-2">
        <svg aria-hidden="true" width={14} height={14} viewBox="0 0 14 14">
          <circle cx={7} cy={7} r={6} className="fill-none stroke-foreground" strokeWidth={1.5} />
        </svg>
        <span>Recorde</span>
      </li>
    </ul>
  );
}

function PointsTable({
  discipline,
  points,
}: {
  discipline: MarkDiscipline;
  points: readonly SeriesPoint[];
}) {
  return (
    <details className="rounded-lg border border-border">
      <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">
        Ver como tabela
      </summary>
      <div className="overflow-x-auto px-3 pb-3">
        <table aria-label={`Marcas em ${discipline.name}`} className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="py-2 pr-3 font-medium">
                Data
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Marca
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Origem
              </th>
              <th scope="col" className="py-2 font-medium">
                Recorde
              </th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.date} className="border-b border-border last:border-0">
                <td className="py-2 pr-3">{formatDay(point.date)}</td>
                <td className="py-2 pr-3">
                  {point.mark}
                  {point.corrected && (
                    <span className="block text-muted-foreground">Corrigida pela equipe</span>
                  )}
                </td>
                <td className="py-2 pr-3">{originLabel(point.origin)}</td>
                <td className="py-2">{point.record ? 'Recorde' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/**
 * One discipline's progress (M7-D29): the best counted mark of each day, a hand-made SVG with a
 * table of the same points for screen readers. The API sends the points, already limited to the
 * last 12 months and with the record flagged.
 */
export function ProgressChart({
  discipline,
  series,
}: {
  discipline: MarkDiscipline;
  series: AthleteMarks['series'];
}) {
  if (series.length === 0) return <p className="text-sm text-muted-foreground">{EMPTY}</p>;

  const points = [...series].sort((a, b) => a.date.localeCompare(b.date));
  const placed = place(points, discipline.measurement === 'time');
  const best = points.reduce((a, b) =>
    (discipline.measurement === 'time' ? b.value < a.value : b.value > a.value) ? b : a,
  );
  const worst = points.reduce((a, b) =>
    (discipline.measurement === 'time' ? b.value > a.value : b.value < a.value) ? b : a,
  );
  const line = placed.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <svg
        role="img"
        aria-label={summary(discipline, points)}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-auto w-full max-w-xl"
      >
        <line
          x1={PLOT.left}
          x2={PLOT.right}
          y1={PLOT.bottom + 12}
          y2={PLOT.bottom + 12}
          className="stroke-border"
        />
        <text x={4} y={PLOT.top + 4} className="fill-muted-foreground text-xs">
          {best.mark}
        </text>
        <text x={4} y={PLOT.bottom + 4} className="fill-muted-foreground text-xs">
          {worst.mark}
        </text>
        <text x={PLOT.left} y={HEIGHT - 6} className="fill-muted-foreground text-xs">
          {formatDay(points[0]!.date)}
        </text>
        {points.length > 1 && (
          <text
            x={PLOT.right}
            y={HEIGHT - 6}
            textAnchor="end"
            className="fill-muted-foreground text-xs"
          >
            {formatDay(points[points.length - 1]!.date)}
          </text>
        )}
        {placed.length > 1 && (
          <polyline
            points={line}
            fill="none"
            className="stroke-muted-foreground"
            strokeWidth={1.5}
            strokeDasharray="3 3"
          />
        )}
        {placed.map((p) => (
          <Marker key={p.point.date} placed={p} />
        ))}
      </svg>
      <p className="text-sm text-muted-foreground">Quanto mais alto no gráfico, melhor a marca.</p>
      <Legend />
      <PointsTable discipline={discipline} points={points} />
    </div>
  );
}

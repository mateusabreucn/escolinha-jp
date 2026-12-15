import type { AttendanceReportRow } from '@escolinha/api-client';
import { TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { Card } from '@/components/ui/card';
import { Badge } from '@/features/groups/ui-parts';
import { cn } from '@/lib/utils';
import { dayCountLabels, EXPECTED_DAYS_LABEL } from './day-count-labels';
import {
  BELOW_MINIMUM,
  incompleteLabel,
  NO_GROUP,
  pendingJustificationsLabel,
} from './report-labels';

const LIST_NAME = 'Frequência dos atletas';

const percentageOf = ({ percentage }: AttendanceReportRow) =>
  percentage === null ? '—' : `${percentage}%`;

const groupsOf = ({ groups }: AttendanceReportRow) =>
  groups.length === 0 ? NO_GROUP : groups.map((group) => group.name).join(', ');

/** The athlete's month, where the percentage comes from: the month on screen travels along. */
const monthPath = (row: AttendanceReportRow, month: string) =>
  `/atletas/${row.athlete.id}?aba=frequencia&mes=${month}`;

const linkClass =
  'flex min-h-11 min-w-0 items-center font-semibold text-primary underline wrap-anywhere focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/** Below the threshold, in words and an icon as well as colour. */
function BelowMinimum() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-danger px-2 py-0.5 text-xs font-medium text-danger">
      <TriangleAlert aria-hidden className="size-3.5" />
      {BELOW_MINIMUM}
    </span>
  );
}

/** What the roll calls of the month still need: counts as the API sends them. */
function Indicators({ row }: { row: AttendanceReportRow }) {
  if (row.incompleteSessions === 0 && row.pendingJustifications === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {row.incompleteSessions > 0 && (
        <Badge tone="accent">{incompleteLabel(row.incompleteSessions)}</Badge>
      )}
      {row.pendingJustifications > 0 && (
        <Badge>{pendingJustificationsLabel(row.pendingJustifications)}</Badge>
      )}
    </span>
  );
}

const counts = (row: AttendanceReportRow) =>
  [
    [dayCountLabels.present, row.present],
    [dayCountLabels.absent, row.absent],
    [dayCountLabels.excused, row.excused],
    [EXPECTED_DAYS_LABEL, row.expectedDays],
  ] as const;

/** On a phone: one card per athlete. */
export function ReportCards({
  rows,
  month,
}: {
  rows: readonly AttendanceReportRow[];
  month: string;
}) {
  return (
    <ul aria-label={LIST_NAME} className="grid grid-cols-1 gap-3">
      {rows.map((row) => (
        <li key={row.athlete.id} aria-label={row.athlete.fullName}>
          <Card
            className={cn('flex flex-col gap-2', row.belowThreshold && 'border-2 border-danger')}
          >
            <div className="flex items-start justify-between gap-3">
              <Link to={monthPath(row, month)} className={linkClass}>
                {row.athlete.fullName}
              </Link>
              <span className="font-display text-3xl font-bold text-primary">
                {percentageOf(row)}
              </span>
            </div>
            <p className="wrap-anywhere text-sm text-muted-foreground">{groupsOf(row)}</p>
            {row.belowThreshold && (
              <span className="self-start">
                <BelowMinimum />
              </span>
            )}
            <dl
              role="group"
              aria-label="Dias no mês"
              className="grid grid-cols-4 gap-2 text-center"
            >
              {counts(row).map(([label, value]) => (
                <div key={label} className="flex min-w-0 flex-col rounded-md bg-muted px-0.5 py-2">
                  <dt className="text-xs text-muted-foreground wrap-anywhere">{label}</dt>
                  <dd className="font-display text-2xl font-bold">{value}</dd>
                </div>
              ))}
            </dl>
            <Indicators row={row} />
          </Card>
        </li>
      ))}
    </ul>
  );
}

const HEADERS = [
  'Atleta',
  dayCountLabels.present,
  dayCountLabels.absent,
  dayCountLabels.excused,
  EXPECTED_DAYS_LABEL,
  'Frequência',
  'Pendências',
];

/** On a wide screen: one table, a row per athlete. */
export function ReportTable({
  rows,
  month,
}: {
  rows: readonly AttendanceReportRow[];
  month: string;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table aria-label={LIST_NAME} className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border bg-muted">
            {HEADERS.map((name) => (
              <th key={name} scope="col" className="px-3 py-2 font-semibold">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.athlete.id}
              className={cn(
                'border-b border-border',
                row.belowThreshold && 'border-l-4 border-l-danger bg-muted',
              )}
            >
              <td className="px-3 py-1">
                <div className="flex flex-col">
                  <Link to={monthPath(row, month)} className={linkClass}>
                    {row.athlete.fullName}
                  </Link>
                  <span className="text-muted-foreground">{groupsOf(row)}</span>
                </div>
              </td>
              <td className="px-3 py-1">{row.present}</td>
              <td className="px-3 py-1">{row.absent}</td>
              <td className="px-3 py-1">{row.excused}</td>
              <td className="px-3 py-1">{row.expectedDays}</td>
              <td className="px-3 py-1">
                <div className="flex flex-col items-start gap-1">
                  <span className="font-semibold">{percentageOf(row)}</span>
                  {row.belowThreshold && <BelowMinimum />}
                </div>
              </td>
              <td className="px-3 py-1">
                <Indicators row={row} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

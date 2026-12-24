import type { AttendanceReportRow } from '@escolinha/api-client';
import { TriangleAlert } from 'lucide-react';
import { DataList, RowLink, type DataColumn } from '@/components/ui/data-list';
import { Badge } from '@/features/groups/ui-parts';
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

const count = (
  key: string,
  label: string,
  value: (row: AttendanceReportRow) => number,
): DataColumn<AttendanceReportRow> => ({
  key,
  label,
  width: '5.5rem',
  labelOnCard: true,
  render: (row) => String(value(row)),
});

function columnsFor(month: string): DataColumn<AttendanceReportRow>[] {
  return [
    {
      key: 'athlete',
      label: 'Atleta',
      width: '1.8fr',
      render: (row) => (
        <span className="flex min-w-0 flex-col">
          <RowLink
            to={monthPath(row, month)}
            className="min-w-0 break-words font-medium underline cut-cells:truncate"
          >
            {row.athlete.fullName}
          </RowLink>
          <span className="text-sm text-muted-foreground wrap-anywhere cut-cells:truncate">
            {groupsOf(row)}
          </span>
        </span>
      ),
      title: (row) => `${row.athlete.fullName}: ${groupsOf(row)}`,
    },
    count('present', dayCountLabels.present, (row) => row.present),
    count('absent', dayCountLabels.absent, (row) => row.absent),
    count('excused', dayCountLabels.excused, (row) => row.excused),
    count('expected', EXPECTED_DAYS_LABEL, (row) => row.expectedDays),
    {
      key: 'percentage',
      label: 'Frequência',
      width: '7.5rem',
      slot: 'badge',
      render: (row) => (
        <span className="flex flex-col items-start gap-1">
          <span className="font-display text-xl font-bold text-link md:text-sm md:font-semibold md:text-foreground">
            {percentageOf(row)}
          </span>
          {row.belowThreshold && <BelowMinimum />}
        </span>
      ),
    },
    {
      key: 'pending',
      label: 'Pendências',
      width: '1.3fr',
      render: (row) => <Indicators row={row} />,
    },
  ];
}

/** The month's report: a row per athlete, the ones below the minimum marked in words and edge. */
export function ReportList({
  rows,
  month,
  stale = false,
}: {
  rows: readonly AttendanceReportRow[];
  month: string;
  stale?: boolean;
}) {
  return (
    <DataList
      label={LIST_NAME}
      columns={columnsFor(month)}
      items={[...rows]}
      getKey={(row) => row.athlete.id}
      getLabel={(row) => row.athlete.fullName}
      rowClassName={(row) =>
        row.belowThreshold
          ? 'border-danger md:border-border md:bg-muted md:shadow-[inset_4px_0_0_0_var(--color-danger)]'
          : undefined
      }
      stale={stale}
    />
  );
}

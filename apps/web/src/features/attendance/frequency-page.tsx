import { getApiAttendanceReportOptions, getApiGroupsOptions } from '@escolinha/api-client';
import { can } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { NewsBadge } from '@/components/news-badge';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { Page, PageToolbar } from '@/components/ui/page';
import { TabBar } from '@/components/ui/tab-bar';
import { ListEmptyState } from '@/components/ui/empty-state';
import { Select } from '@/components/ui/select';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { isDenied } from './denied';
import { ExportCsvButton } from './export-csv-button';
import { JustificationQueue } from './justification-queue';
import { MonthNavigator } from './month-navigator';
import { currentMonth, monthFromAddress } from './month-labels';
import { MonthStatus } from './month-status';
import { ReportList } from './report-list';
import { reportQuery } from './report-query';
import {
  ALL_GROUPS,
  FREQUENCY_TITLE,
  GROUPS_ERROR,
  pendingJustificationsLabel,
  REPORT_DENIED,
  REPORT_EMPTY,
  REPORT_ERROR,
  REPORT_NO_ACCESS,
  REPORT_TAB,
  thresholdNote,
} from './report-labels';
import { canOpenFrequency, useDecidableJustifications } from './use-pending-justifications';
import { JUSTIFICATIONS_TITLE } from './justification-labels';

const QUEUE_TAB = 'justificativas';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The group the address asks for, when it is an id and (once the groups are known) a known one. */
function groupFromAddress(asked: string | null, known: readonly { id: string }[] | undefined) {
  if (asked === null || !UUID.test(asked)) return undefined;
  return known === undefined || known.some((group) => group.id === asked) ? asked : undefined;
}

function GroupFilter({
  value,
  onChange,
}: {
  value: string | undefined;
  onChange: (groupId: string | undefined) => void;
}) {
  const groups = useQuery({
    ...getApiGroupsOptions({ query: { active: 'all' } }),
    retry: false,
  });
  return (
    <FilterField label="Grupo" id="frequency-group">
      <Select
        id="frequency-group"
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value || undefined)}
      >
        <option value="">{ALL_GROUPS}</option>
        {value !== undefined && groups.data === undefined && (
          <option value={value}>Grupo escolhido</option>
        )}
        {groups.data?.map((group) => (
          <option key={group.id} value={group.id}>
            {group.active ? group.name : `${group.name} (desativado)`}
          </option>
        ))}
      </Select>
      {groups.isError && (
        <p className="text-sm text-muted-foreground">
          {GROUPS_ERROR}{' '}
          <Button
            type="button"
            variant="link"
            size="flush"
            className="mx-0 align-baseline"
            onClick={() => void groups.refetch()}
          >
            Tentar novamente
          </Button>
        </p>
      )}
    </FilterField>
  );
}

function ReportBody({
  query,
  month,
  groupId,
  onClearGroup,
}: {
  query: ReportQuery;
  month: string;
  groupId: string | undefined;
  onClearGroup: () => void;
}) {
  if (query.isError && isDenied(query.error)) return <p role="alert">{REPORT_DENIED}</p>;
  if (query.data === undefined) {
    return query.isError ? (
      <RetryNote message={REPORT_ERROR} onRetry={() => void query.refetch()} />
    ) : (
      <LoadingNote />
    );
  }
  const { rows, threshold, minDays } = query.data;
  if (rows.length === 0) {
    return (
      <ListEmptyState
        icon={Users}
        title={REPORT_EMPTY}
        hasActiveFilters={groupId !== undefined}
        onClearFilters={onClearGroup}
      />
    );
  }
  return (
    <>
      <p className="text-sm text-muted-foreground">{thresholdNote(threshold, minDays)}</p>
      <ReportList rows={rows} month={month} />
    </>
  );
}

function useReport(month: string, groupId: string | undefined) {
  return useQuery({
    ...getApiAttendanceReportOptions({ query: reportQuery(month, groupId) }),
    retry: false,
    // A roll call may have been taken since this screen was last open.
    refetchOnMount: 'always',
  });
}

type ReportQuery = ReturnType<typeof useReport>;

/** The month and the group of the report, read from the address (and changed in it). */
function useReportAddress() {
  const [params, setParams] = useSearchParams();
  const current = currentMonth();
  const month = monthFromAddress(params.get('mes'), current);
  const groups = useQuery({ ...getApiGroupsOptions({ query: { active: 'all' } }), retry: false });
  const groupId = groupFromAddress(params.get('grupo'), groups.data);

  function change(name: 'mes' | 'grupo', value: string | undefined) {
    const next = new URLSearchParams(params);
    if (value === undefined) next.delete(name);
    else next.set(name, value);
    setParams(next, { replace: true });
  }

  return { current, month, groupId, change };
}

type ReportAddress = ReturnType<typeof useReportAddress>;

function ReportTab({
  address,
  canReopen,
  canClose,
}: {
  address: ReportAddress;
  canReopen: boolean;
  canClose: boolean;
}) {
  const { current, month, groupId, change } = address;
  const query = useReport(month, groupId);
  const clearGroup = () => change('grupo', undefined);

  return (
    <div className="flex flex-1 flex-col gap-4">
      <PageToolbar>
        <MonthNavigator
          month={month}
          current={current}
          onChange={(value) => change('mes', value)}
        />
        <FilterBar
          activeCount={groupId !== undefined ? 1 : 0}
          hideClear={groupId !== undefined && query.data?.rows.length === 0}
          onClear={clearGroup}
        >
          <GroupFilter value={groupId} onChange={(value) => change('grupo', value)} />
        </FilterBar>
      </PageToolbar>
      <MonthStatus month={month} canReopen={canReopen} canClose={canClose} />
      <ReportBody query={query} month={month} groupId={groupId} onClearGroup={clearGroup} />
    </div>
  );
}

/**
 * `/frequencia` (M6 spec §4.2): the month's report with its situation, and the queue of
 * justifications to decide. Shown to whoever opens the report; hiding is a convenience, the API
 * checks every request. The month, the group and the tab live in the address.
 */
export function FrequencyPage() {
  const { actor, status } = useCurrentActor();
  const [params, setParams] = useSearchParams();
  const pending = useDecidableJustifications(actor);
  const address = useReportAddress();
  const tab = params.get('aba') === QUEUE_TAB ? QUEUE_TAB : 'relatorio';
  const open = status !== 'loading' && canOpenFrequency(actor);

  let body: ReactNode;
  if (status === 'loading') body = <LoadingNote />;
  else if (!canOpenFrequency(actor)) body = <p>{REPORT_NO_ACCESS}</p>;
  else {
    const select = (next: string) => {
      const copy = new URLSearchParams(params);
      if (next === QUEUE_TAB) copy.set('aba', QUEUE_TAB);
      else copy.delete('aba');
      setParams(copy, { replace: true });
    };
    body = (
      <>
        <PageToolbar>
          <TabBar
            label="Seções da frequência"
            prefix="frequency"
            tabs={[
              { id: 'relatorio', label: REPORT_TAB },
              {
                id: QUEUE_TAB,
                label: JUSTIFICATIONS_TITLE,
                badge: <NewsBadge count={pending} label={pendingJustificationsLabel(pending)} />,
              },
            ]}
            current={tab}
            onSelect={select}
          />
        </PageToolbar>
        <div
          role="tabpanel"
          id={`frequency-panel-${tab}`}
          aria-labelledby={`frequency-tab-${tab}`}
          className="flex flex-1 flex-col"
        >
          {tab === QUEUE_TAB ? (
            <JustificationQueue />
          ) : (
            <ReportTab
              address={address}
              canReopen={can(actor, 'attendanceMonths.reopen')}
              canClose={can(actor, 'attendanceMonths.close')}
            />
          )}
        </div>
      </>
    );
  }

  return (
    <Page
      title={FREQUENCY_TITLE}
      actions={
        open &&
        tab === 'relatorio' && <ExportCsvButton month={address.month} groupId={address.groupId} />
      }
    >
      {body}
    </Page>
  );
}

import {
  can,
  countedStatus,
  dailyFrequency,
  effectiveStatus,
  incompleteRecords,
  isBelowThreshold,
  isRollCallTaken,
  monthBounds,
  monthlySummary,
  monthStatus,
  type Actor,
  type AttendanceStatus,
} from '@escolinha/shared';
import type { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, notFound } from '../../http/errors.js';
import type { DbExecutor } from '../auth/auth.repository.js';
import { attendanceSettingsFor, type AttendanceSettings } from '../settings/settings.service.js';
import { csvDocument, textCell } from './frequency.csv.js';
import {
  findLiveAthleteNamed,
  groupsInMonth,
  justificationPeriods,
  monthRecords,
  reportAthletes,
  sessionMarks,
  type MonthRecord,
  type PeriodRow,
} from './frequency.repository.js';
import type {
  athleteAttendanceMonthSchema,
  attendanceReportRowSchema,
  attendanceReportSchema,
  attendanceSummarySchema,
} from './frequency.schemas.js';
import { reopeningsOf } from './months.repository.js';

type AthleteMonthView = z.input<typeof athleteAttendanceMonthSchema>;
type SummaryView = z.input<typeof attendanceSummarySchema>;
type ReportRowView = z.input<typeof attendanceReportRowSchema>;
export type AttendanceReportView = z.input<typeof attendanceReportSchema>;

const athleteNotFound = () => notFound('athlete_not_found', 'Atleta não encontrado.');

// Computing (M6-D15, D17, D18): every number comes from the shared rules; this only groups rows.

interface CountedRecord extends MonthRecord {
  /** What it counts as (`countedStatus`, M6-D17): the days and every number come from this. */
  countedStatus: AttendanceStatus | null;
  /** What was marked or justified (M6-D15); null is what "chamada incompleta" counts. */
  markedStatus: AttendanceStatus | null;
  justification: 'accepted' | 'pending' | null;
}

/** The moment the numbers are read at, and the roll calls that were taken (M6-D17). */
interface CountingContext {
  now: Date;
  takenSessions: ReadonlySet<string>;
}

const covers = (period: PeriodRow, date: string) =>
  period.fromDate <= date && date <= period.toDate;

/** One athlete's month from their records and justification periods (both of that athlete). */
function computeMonth(
  records: readonly MonthRecord[],
  periods: readonly PeriodRow[],
  settings: AttendanceSettings,
  { now, takenSessions }: CountingContext,
): {
  days: { date: string; status: AttendanceStatus | null; records: CountedRecord[] }[];
  summary: SummaryView;
} {
  const accepted = periods.filter((period) => period.status === 'accepted');
  const pending = periods.filter((period) => period.status === 'pending');
  const byDay = new Map<string, CountedRecord[]>();
  for (const record of records) {
    const counted: CountedRecord = {
      ...record,
      countedStatus: countedStatus(record, accepted, record.date, {
        rollCallTaken: takenSessions.has(record.sessionId),
        now,
      }),
      markedStatus: effectiveStatus(record, accepted, record.date),
      justification: accepted.some((period) => covers(period, record.date))
        ? 'accepted'
        : pending.some((period) => covers(period, record.date))
          ? 'pending'
          : null,
    };
    byDay.set(record.date, [...(byDay.get(record.date) ?? []), counted]);
  }
  const days = [...byDay].map(([date, dayRecords]) => ({
    date,
    status: dailyFrequency(dayRecords),
    records: dayRecords,
  }));
  const summary = monthlySummary(days.map((day) => day.status));
  return {
    days,
    summary: {
      ...summary,
      belowThreshold: isBelowThreshold(
        summary,
        settings.lowAttendanceThreshold,
        settings.lowAttendanceMinDays,
      ),
    },
  };
}

const groupBy = <T>(rows: readonly T[], keyOf: (row: T) => string) => {
  const map = new Map<string, T[]>();
  for (const row of rows) map.set(keyOf(row), [...(map.get(keyOf(row)) ?? []), row]);
  return map;
};

const byAthlete = (row: { athleteId: string }) => row.athleteId;

/** The roll calls of these records that were taken, judged from all their records (M6-D17). */
async function takenSessionsOf(
  db: DbExecutor,
  records: readonly MonthRecord[],
): Promise<ReadonlySet<string>> {
  const marks = await sessionMarks(db, [...new Set(records.map((record) => record.sessionId))]);
  const taken = [...groupBy(marks, (mark) => mark.sessionId)]
    .filter(([, sessionRecords]) => isRollCallTaken(sessionRecords))
    .map(([sessionId]) => sessionId);
  return new Set(taken);
}

// The athlete's month (M6-D17, D18, D19)

/**
 * `GET /athletes/:id/attendance?month=`. The athlete, linked guardians, a coach who coaches them
 * and staff (`attendance.readAthlete`); anyone else, a missing athlete and a deleted person get
 * the same 404 (M6-D25). `now` says whether the month's deadline passed (M6-D17).
 */
export async function athleteMonth(
  db: Db,
  actor: Actor,
  athleteId: string,
  month: string,
  now: Date,
): Promise<AthleteMonthView> {
  const athlete = await findLiveAthleteNamed(db, athleteId);
  if (!athlete || !can(actor, 'attendance.readAthlete', { athleteId: athlete.id })) {
    throw athleteNotFound();
  }
  const bounds = monthBounds(month);
  const [records, periods, settings] = await Promise.all([
    monthRecords(db, [athlete.id], bounds),
    justificationPeriods(db, [athlete.id], bounds),
    attendanceSettingsFor(db),
  ]);
  const takenSessions = await takenSessionsOf(db, records);
  const { days, summary } = computeMonth(records, periods, settings, { now, takenSessions });
  return {
    athlete,
    month,
    summary,
    days: days.map((day) => ({
      date: day.date,
      status: day.status,
      sessions: day.records.map((record) => ({
        sessionId: record.sessionId,
        assignmentId: record.assignmentId,
        training: record.training,
        group: record.group,
        event: record.event,
        startTime: record.startTime,
        endTime: record.endTime,
        status: record.status,
        // What the session reads: an excused record of a roll call nobody took still reads so,
        // although it counts for nothing (M6-D17).
        effectiveStatus: record.countedStatus ?? record.markedStatus,
        note: record.note,
        justification: record.justification,
      })),
    })),
  };
}

// The report (M6-D19, D20)

/** The report rows of the athletes `lists` keeps, below the threshold first, then by name. */
async function buildReport(
  db: DbExecutor,
  month: string,
  groupId: string | undefined,
  lists: (athleteId: string) => boolean,
  now: Date,
): Promise<AttendanceReportView> {
  const bounds = monthBounds(month);
  const athletes = (await reportAthletes(db, bounds, groupId)).filter((athlete) =>
    lists(athlete.id),
  );
  const ids = athletes.map((athlete) => athlete.id);
  const [records, periods, memberships, settings, reopenings] = await Promise.all([
    monthRecords(db, ids, bounds),
    justificationPeriods(db, ids, bounds),
    groupsInMonth(db, ids, bounds),
    attendanceSettingsFor(db),
    reopeningsOf(db, bounds.firstDay),
  ]);
  const takenSessions = await takenSessionsOf(db, records);
  const unclosed = reopenings.find(({ row }) => row.closedAt === null)?.row ?? null;
  const status = monthStatus(month, now, unclosed);
  const recordsOf = groupBy(records, byAthlete);
  const periodsOf = groupBy(periods, byAthlete);
  const groupsOf = groupBy(memberships, byAthlete);

  const rows: ReportRowView[] = athletes.map((athlete) => {
    const athletePeriods = periodsOf.get(athlete.id) ?? [];
    const { days, summary } = computeMonth(
      recordsOf.get(athlete.id) ?? [],
      athletePeriods,
      settings,
      { now, takenSessions },
    );
    return {
      athlete,
      groups: (groupsOf.get(athlete.id) ?? []).map(({ id, name }) => ({ id, name })),
      ...summary,
      incompleteSessions: incompleteRecords(
        days.flatMap((day) => day.records).map((record) => record.markedStatus),
        status,
      ),
      pendingJustifications: athletePeriods.filter((period) => period.status === 'pending').length,
    };
  });
  // `athletes` is already by name: a stable sort keeps that order inside each part.
  rows.sort((a, b) => Number(b.belowThreshold) - Number(a.belowThreshold));
  return {
    month,
    threshold: settings.lowAttendanceThreshold,
    minDays: settings.lowAttendanceMinDays,
    rows,
  };
}

/**
 * The report rows `actor` may see. Opening it is `attendance.report { kind: 'report' }`; each row
 * is then kept only when `attendance.report { kind: 'athlete' }` allows it, so a coach gets the
 * athletes they coach and nothing else, also with a group (M6-D19).
 */
export async function attendanceReport(
  db: DbExecutor,
  actor: Actor,
  month: string,
  groupId: string | undefined,
  now: Date,
): Promise<AttendanceReportView> {
  if (!can(actor, 'attendance.report', { kind: 'report' })) throw forbidden();
  const lists = (athleteId: string) =>
    can(actor, 'attendance.report', { kind: 'athlete', athleteId });
  return buildReport(db, month, groupId, lists, now);
}

/**
 * The whole foundation's report, with no permission check, for a job that has no user: the monthly
 * email to the management notice address (M6-D21). Never call it to answer a request.
 */
export function foundationAttendanceReport(
  db: DbExecutor,
  month: string,
  now: Date,
): Promise<AttendanceReportView> {
  return buildReport(db, month, undefined, () => true, now);
}

const CSV_HEADERS = [
  'Atleta',
  'Grupos',
  'Presenças',
  'Faltas',
  'Faltas justificadas',
  'Dias esperados',
  'Frequência',
  'Abaixo do limite',
  'Chamadas incompletas',
  'Justificativas pendentes',
];

/** `GET /attendance/report.csv`: the same rows as the report, for Excel (M6-D20). */
export async function attendanceReportCsv(
  db: Db,
  actor: Actor,
  month: string,
  groupId: string | undefined,
  now: Date,
): Promise<{ filename: string; content: string }> {
  const report = await attendanceReport(db, actor, month, groupId, now);
  const lines = report.rows.map((row) => [
    textCell(row.athlete.fullName),
    textCell(row.groups.map((group) => group.name).join(', ')),
    String(row.present),
    String(row.absent),
    String(row.excused),
    String(row.expectedDays),
    row.percentage === null ? '—' : `${row.percentage}%`,
    row.belowThreshold ? 'Sim' : 'Não',
    String(row.incompleteSessions),
    String(row.pendingJustifications),
  ]);
  return {
    filename: `frequencia-${month}.csv`,
    content: csvDocument([CSV_HEADERS, ...lines]),
  };
}

# M6 — Attendance (milestone spec)

> **Status:** approved by Mateus (2026-12-04) · **Date:** 2026-12-04 · **Window:** Fri 12-04 (Mateus's
> plan; the Linear target date stays as planned)
> **Parent:** `2026-11-12-escolinha-jp-system-design.md` (§3.3 permissions and tiers, §3.4 audit,
> §4.6 attendance, §4.11 settings, §5.2 background jobs)
> **Builds on:** `2026-12-01-m5-groups-and-trainings-design.md` (assignments, the reach function
> M5-D9, assignment managers M5-D8 as amended by DEV-184, coach scope M5-D1, weeks M5-D20) and
> `2026-11-24-m4-enrollment-and-athletes-design.md` (files, "Minha área", catalogs, settings row)
> **Data model:** `docs/database/schema.dbml` v0.7 → v0.8
> **Execution:** an orchestrator session runs the issues below with subagents. This spec doubles as
> the plan: §7 gives the order and the interfaces each task produces. No separate plan document.

## 1. Goal

At the end of M6, a coach takes the roll call of a scheduled training on the phone, at the track,
even when the internet drops after the roll call was opened. Athletes and guardians see the
athlete's attendance and send a justification (with an optional medical certificate) that a coach
or management accepts or refuses. Management sees the monthly attendance of every athlete, closes
each month on day 5 of the next one, reopens a month only with a written reason that the report
shows, and receives on day 6 one email with the full report of the closed month, the athletes below
the threshold first.

**Why now:** M6 is the end of the critical path (M1 → M3 → M4 → M5 → M6). The foundation reports
attendance to its sponsors and to the prefecture, and the low-attendance list is how management
reaches families before an athlete drops out.

**Provisional model.** The system spec marks attendance `[PROVISIONAL]`. Mateus decided to build
M5–M7 first and show the client afterwards (2026-11-30). Changes after the client's feedback become
M10 issues.

## 2. Scope

**In M6:**

- Roll call sessions on scheduled trainings (assignments), opened by a coach, with the expected list
  frozen at opening; statuses present, absent, excused, or not marked yet; "Marcar todos presentes";
  adding an athlete who was not expected; removing one with a reason.
- Roll call that keeps working offline after it was opened (M6-D6), never claiming "saved" before
  the server confirmed.
- Justifications for one day or a period, with an optional attachment, accepted or refused by a
  coach of the athlete or management.
- Derived daily frequency and monthly percentage; the athlete's month for the athlete, guardians,
  coaches and management; the monthly report per group with CSV export.
- Month close on day 5 of the next month, reopening by management or admin with a reason, shown in
  the report with the changes made while reopened.
- Settings: low-attendance threshold, minimum expected days, and the management notice email.
- One monthly email on day 6 to the notice email; the background scheduler that sends it.
- E2E: open a roll call, mark offline, come back online, justification accepted, the report shows
  the percentage.

**Not in M6:** event sessions (M7 adds them to the same tables, M6-D16); a weekly email (Mateus,
2026-12-04: only the monthly one); notifications to athletes, guardians or coaches (no email or push
about absences or justification decisions; the panel shows them); a fully offline panel (only the
roll call works offline, M6-D6); attendance-based automatic status changes (an athlete is never
deactivated by the system); feedback answers counting as presence (M6-D2).

**Anti-goals** (a failure even if it "works"):

- The panel showing "Salvo" for a mark the server has not stored, or silently dropping a mark that
  was taken offline (a failed mark stays visible with its reason until someone acts on it).
- A mark, a justification or a roll call change landing in a closed month without a reopening.
- A reopening without a reason, an author and a visible trace in the report.
- A coach marking or reading attendance of a session they do not manage, or reading the
  justifications of an athlete they do not coach; an athlete or guardian reading anyone else's.
- Justification reasons or attachments (often medical) in logs, error messages or audit values.
- Roster changes after a roll call was opened changing who was expected that day.
- A forgotten roll call lowering anyone's percentage.
- Two monthly emails for the same month, or none because the server was down at the scheduled time.
- Deleting an assignment, or moving its date, after its roll call exists (attendance history lost).

## 3. Decisions

| # | Decision |
| --- | --- |
| M6-D1 | **A session is a roll call opened on a scheduled training.** Table `attendance_sessions`, at most one per assignment. A scheduled training without an opened roll call has no session and counts for nobody. Group and individual assignments both can have one. |
| M6-D2 ★ | **Only roll calls count; feedback does not** (Mateus, 2026-12-04). Attendance is taken by hand. "O treino foi feito?" in the athlete's answer never marks presence. If an athlete says they trained at home, the coach may open the roll call of that individual training and mark them present; it is not expected day to day. |
| M6-D3 | **Who opens and marks.** The assignment's managers (M5-D8 as amended by DEV-184: management, admin, the group's current coaches for a group assignment, the creator and every coach of the athlete for an individual one). The same people mark, add and remove athletes. Anyone else gets 404 (same rule as reading the assignment). |
| M6-D4 | **When.** A roll call opens from the assignment's date on (Rio Verde calendar day; 409 `attendance_not_open_yet` before), while that date's month is open (M6-D11). Opening twice returns the existing session (200), so a retry or two coaches opening at once is harmless (unique `assignment_id`, insert … on conflict do nothing, then read). |
| M6-D5 | **Expected list frozen at opening.** The session stores one record per athlete returned by `athletesReachedBy(tx, assignmentId)` at that moment (M5-D9: roster on that date minus exclusions, the individual athlete, and athletes who already answered even if they left the group afterwards — Mateus, 2026-12-04), each with no status, with two adjustments (Claude's calls): athletes whose status is `inactive` at opening are left out (they no longer train; `athletesReachedBy` keeps them for past dates for the M5 views), and athletes excluded from a group assignment with reason `customized` whose personalized copy is on the same date are included, with the badge "Treino personalizado", because they train with the group at the track. Later roster, exclusion or customize changes never change the list. An athlete whose status is `on_leave` when the roll call opens enters as `excused` with the note "Afastado" (Claude's call: leave is not an absence; the status at opening is used, there is no status history, and roll calls are normally opened on the day). The assignment row is locked `FOR NO KEY UPDATE` while opening. **Amended (DEV-212):** the note holds only while the athlete was not marked as having trained or missed: a `present` or `absent` mark that is applied clears it, and so does adding a removed athlete back; an `excused` mark or clearing the status keeps it. |
| M6-D6 ★ | **Offline roll call, option B** (Mateus, 2026-12-04). Opening needs the internet once (the server freezes the list). From then on the roll call screen works without internet: the session and its list are kept in the browser's IndexedDB; every tap is written to an IndexedDB queue before the screen changes; the queue is sent in batches when online (on the `online` event, when the app opens or comes back to the foreground, and every 30 s while there are pending marks). The screen shows per athlete "pendente" until the server confirms, and a global banner "N marcações aguardando internet" on every panel screen while the queue is not empty. "Salvo" appears only after the server's answer covering every mark of the session. A mark the server refuses (closed month, athlete removed, no access) stays in a "não enviadas" list with the reason and a "Descartar" button; it is never dropped silently. The panel asks for persistent storage (`navigator.storage.persist()`). The existing service worker (`generateSW` with the `index.html` fallback) already serves the app offline; what blocks an offline reload today is `RequireAuth`, which calls `GET /auth/me` and fails offline. For `/chamada/:assignmentId` only, the panel keeps the last `/auth/me` answer in IndexedDB and, when the request fails for lack of network (never on 401), renders the roll call with that cached user; every other screen keeps today's behaviour and never renders without a confirmed session. When that request gets no answer, the session error screen of the other routes also offers the stored roll calls of that cached user, dated today (Rio Verde calendar day) or with marks still to send, as links to `/chamada/:assignmentId` (DEV-204). The queue is keyed by user id: marks are sent only while that same user is signed in (`marked_by` is always the authenticated sender). Signing out with pending marks asks for confirmation ("N marcações ainda não foram enviadas e ficarão guardadas neste aparelho até você entrar de novo") and keeps them; another user signing in on the same phone never sends them. A 401 during sync sends the user to `/entrar` as today, and the queue resumes after the same user signs in again. Known limits, stated on screen help: a lost or broken phone, or cleared browser data, loses pending marks; on iPhone this works reliably only with the app installed on the home screen. |
| M6-D7 | **Writes are idempotent and last-write-wins by tap time.** `PUT /attendance/sessions/:id/records` takes `{ records: [{ athleteId, status, markedAt }] }` (status `present`, `absent`, `excused` or `null` to clear). The server keeps, per record, the mark with the latest `markedAt`; an older one is ignored and reported back as `stale`, with the stored value, so the screen shows what won. `markedAt` is clamped to [session `opened_at`, server now]. A `markedAt` more than 2 minutes ahead of the server clock is not trusted: it only fills a record nobody marked, and against a stored mark it is reported `stale` (so a resend from a phone whose clock runs ahead never overwrites a newer mark); a time before the opening is raised to the opening. The panel therefore corrects the device clock: it measures the offset from the HTTP `Date` header of real network answers (opening the roll call and each sync, never a cached answer), keeps it with the stored session and applies it to `markedAt` before queueing a tap (DEV-194). Resending the same batch changes nothing. Each mark is judged alone: the answer lists `applied`, `stale` (with the stored value) and `rejected` (with a code: `athlete_not_in_session`, `athlete_removed`); one rejected mark never fails the others. A closed month or a session the user cannot reach still fails the whole request (409 / 404), and the panel moves all its marks to "não enviadas". |
| M6-D8 | **"Marcar todos presentes"** sets `present` on every record that has no status, never overwriting a mark. It is a client action that queues one mark per athlete (so it also works offline). |
| M6-D9 | **Adding and removing athletes.** A manager adds any athlete they may pick (M5 picker; active or on leave, not inactive, not deleted) to an open session: a record with `added = true`, marked `present` by default. A manager removes a record with a mandatory reason (≤ 200 characters, for example "saiu do grupo antes desta data"): it is soft-removed (`removed_at`, `removed_by`, `removed_reason`), leaves every count and can be added back. Both need the internet (Claude's call: rare actions, and the add needs the picker). |
| M6-D10 | **Edits and audit.** Marks can be changed until the month closes. The first status set on a record is not audited (it is the roll call itself, with `marked_by` and `marked_at`); every later change of a non-empty status is audited as `attendance.update` with before and after status. `attendance.open`, `attendance.athlete_add`, `attendance.athlete_remove` (reason as a sensitive field) are audited. While a month is reopened, every write in it is audited, first marks included, with the reopening id, so the reopening's change list (M6-D12) is complete. All in the same transaction as the write. |
| M6-D11 ★ | **Month close** (Mateus, 2026-12-04). A month is open until the end of day 5 of the next month (23:59:59 in America/Sao_Paulo); then it is closed, with no job needed (computed from the clock). While a month is closed nobody opens a session, marks, adds, removes, or submits a justification for a date in it: 409 `attendance_month_closed`, with a pt-BR message naming the month. A justification submitted in time can still be decided after the close (Mateus approved, 2026-12-04): the decision is what the family waited for, not something they did late. |
| M6-D12 ★ | **Reopening** (Mateus, 2026-12-04). Only management or admin reopen a closed month, with a mandatory reason (≤ 500 characters). Table `attendance_month_reopenings` stores who, when, why, and when it closes again. A reopening lasts 7 days or until management or admin closes it with "Fechar mês" (Mateus approved, 2026-12-04). One active reopening per month. While reopened every write of M6-D11 is allowed. The report and the month screen show each reopening ("Reaberta após o prazo em 08/12/2026 por Fulano: motivo …") and the list of changes made during it (from the audit log: author, time, athlete, before → after; every write in a reopened month is audited, M6-D10). Justification decisions made after the close without a reopening (allowed by M6-D11) are listed too, as "decididas após o fechamento". Audited as `attendance.month_reopen` and `attendance.month_close`. |
| M6-D13 | **Coach marks "justificado" directly** (Mateus approved, 2026-12-04). In the roll call a manager may mark `excused` without a justification record; they are the person who would accept it. |
| M6-D14 ★ | **Justifications** (Mateus, 2026-12-04). The athlete, any linked guardian, a coach of the athlete, management or admin submits one: a date or a period (`from_date` ≤ `to_date`, at most 31 days), a reason (1–1000 characters) and an optional attachment (PDF, JPEG or PNG; same size cap as athlete documents). Every date of the period must be in an open month (M6-D11), and `to_date` at most 60 days after today (warning ahead of a trip or surgery). Status `pending`; a coach of the athlete (`coachedAthleteIds`), management or admin accepts or refuses it with an optional note (≤ 500 characters). A justification submitted by a coach of the athlete, management or admin is accepted at once by its author. The submitter cancels their own pending one. A decided one can be decided again by a decider while its months are open (audited). Audited: `attendance_justification.submit`, `.decide`, `.cancel`, the reason and note as sensitive fields. |
| M6-D15 | **Effective status is derived, never copied.** For a record: `present` if marked present; otherwise `excused` if marked excused or an accepted justification of that athlete covers the session's date; otherwise `absent` if marked absent; otherwise not marked. So a justification accepted later, for a period, also covers roll calls opened afterwards, and refusing or cancelling it undoes the effect, with no record rewritten. After the month's deadline the frequency may count a record that is not marked as absent (M6-D17). The roll call screen shows a "Justificado" badge on athletes covered by an accepted justification, and "Justificativa pendente" on a pending one. |
| M6-D16 | **Events come in M7.** `attendance_sessions.assignment_id` is the only source in M6. M7 adds `event_id`, makes `assignment_id` nullable and adds the "exactly one source" CHECK; its frozen list is the convoked athletes who did not answer "no" (system spec §4.6). Everything below counts sessions, whatever their source. |
| M6-D17 ★ | **Daily frequency** (system spec §4.6). Only a roll call that was taken counts, that is, one with at least one non-removed record of that session marked `present` or `absent` (Mateus, 2026-12-07). A session with no such mark counts for nobody, before and after the month's deadline and also while the month is reopened: neither its blank records nor its excused ones (marked `excused`, "Afastado", or covered by an accepted justification). It counts from the moment someone is marked `present` or `absent`, and stops counting if no such mark is left. A deleted athlete's mark still shows the roll call was taken (Claude's call: deleting a person never changes another athlete's numbers). Per athlete and calendar day, over the non-removed records of that day's sessions that count: the day is expected if there is at least one; present if any is present; excused if none is present and every one is excused; absent otherwise. A record of a taken roll call counts with its effective status (M6-D15). A record with none is ignored until the month's deadline (the end of day 5 of the next month, M6-D11); from then on it counts as `absent`. An accepted justification covering the date still wins, also when accepted after the deadline. A reopening does not move the deadline: the record stays absent until someone marks it. Derived on read, with no record written and no job; the athlete's month, the report, the CSV and the monthly email use the same rule. In the athlete's month an excused session of a roll call that was not taken still reads "Justificado", while its day and the totals leave it out; the roll call screen keeps showing what was marked. The report flags records with no effective status as "chamada incompleta" while the month is open or reopened; a closed month shows none. |
| M6-D18 | **Monthly percentage** = present days ÷ (expected days − excused days), over all of the athlete's sessions of the month whatever their group (attendance is per day, M6-D17; a group filter only chooses which athletes are listed), shown as a whole percentage rounded half up; no percentage ("—") when the denominator is 0. "Below the threshold" compares the exact fraction with the threshold (`< threshold / 100`) and applies only with at least `low_attendance_min_days` expected days. Pure functions in `@escolinha/shared`, used by the API, the panel and the email. |
| M6-D19 | **Who sees attendance.** The athlete and linked guardians: the athlete's months, days, sessions and justifications ("Minha área" → Frequência). A coach: the sessions they manage and the attendance and justifications of athletes they coach (coach scope M5-D1); the report limited to those athletes. Management and admin: everything. Justification reasons and attachments follow the health tier (system spec §3.3): never to anyone outside that list. |
| M6-D20 | **Report.** `GET /attendance/report?month=YYYY-MM&groupId=` lists per athlete: present, absent and excused days, expected days, percentage, below-threshold flag, incomplete sessions, pending justifications, and the groups the athlete belonged to that month; sorted below-threshold first, then by name. CSV export of the same rows (`;` separator, UTF-8 with BOM, pt-BR headers, so it opens in Excel). The month header shows open/closed/reopened, the close date and the reopenings with their changes (M6-D12). |
| M6-D21 ★ | **Monthly email only** (Mateus, 2026-12-04). On day 6 at 07:00 Rio Verde, one email for the month just closed to `foundation_settings.notice_email` ("E-mail de avisos da gestão", meant for future management notices as well). Content: totals, the athletes below the threshold first (name, groups, percentage, present / expected / excused days), then every athlete grouped by group, the number of pending justifications, and a link to the report in the panel. No health data, no justification reasons. The outbox row holds the rendered report data (the worker renders from the payload alone); once the email is delivered or has failed for good, the worker replaces the payload with `{ month }`, as it already removes tokens (Claude's call: no copy of the report kept in the outbox). Empty notice email: no email; the settings screen warns that the monthly report will not be sent. |
| M6-D22 | **Scheduler.** A single `node-cron` scheduler inside the API process (system spec §5.2, D16), enabled by `SCHEDULER_ENABLED` (default on; tests off). Each run is recorded in `scheduled_runs` (`job`, `period`, unique together), inserted in the same transaction that queues the email in `email_outbox`, so a restart, a second instance or a retry never sends twice. On startup, and every hour, the scheduler catches up: if today is day 6 or later and the previous month has no run, it runs now. The weekly template `low_attendance_weekly` mentioned in older comments is not built. |
| M6-D23 | **Settings.** Configurações → "Frequência e avisos": threshold (1–100 %, default 60), minimum expected days (1–31, default 3), notice email (valid email or empty). Management and admin read and edit; audited as `settings.update`. The columns already exist except `notice_email`. |
| M6-D24 | **Scheduled trainings keep their history.** An assignment with a session can no longer be deleted or have its date changed (409 `assignment_has_attendance`, pt-BR message); time and location still change. Exclusions, restore and customize keep working on it, but do not change the frozen list (M6-D5). |
| M6-D25 | **Deleted and inactive athletes.** Records of a person deleted later stay in the database and leave every list, count and email. An athlete made inactive keeps their past records and percentages. **Amended (DEV-212):** an athlete made inactive on or before a month's first day (`athletes.left_at`) with no non-removed record in it is not listed in that month's report, CSV or monthly email, with or without a group. With no status history, an athlete made active again is listed by membership as before. |

## 4. Users, screens and permissions

### 4.1 Permission matrix (policies in `packages/shared/src/permissions/policies/`)

| Action | Management / admin | Coach | Athlete / guardian |
| --- | --- | --- | --- |
| `attendance.open`, `attendance.mark`, `attendance.manageAthletes` | yes | assignment manager (M6-D3) | no |
| `attendance.read` (a session) | yes | assignment manager | no |
| `attendance.readAthlete` (months, days of one athlete) | yes | coaches the athlete | self / linked |
| `attendance.report` | every athlete | athletes they coach | no |
| `attendanceJustifications.submit` | yes (accepted at once) | coaches the athlete (accepted at once) | self / linked |
| `attendanceJustifications.read` (incl. file) | yes | coaches the athlete | self / linked |
| `attendanceJustifications.decide` | yes | coaches the athlete | no |
| `attendanceJustifications.cancel` | own pending | own pending | own pending |
| `attendanceMonths.reopen`, `attendanceMonths.close` | yes | no | no |
| `settings.readAttendance`, `settings.updateAttendance` | yes | no | no |

Outsiders get 404 on a session, a justification or an athlete they cannot reach; 403 only where the
resource is already visible (for example a coach trying to reopen a month). Every denied case has a
test with "database unchanged".

### 4.2 Screens (pt-BR, mobile first, 360 px, 44 px targets)

- **Minha semana / treino agendado** (coach, management): each card shows "Fazer chamada" or the
  roll call state ("Chamada: 12 de 15 marcados", "Chamada completa"); an
  unmarked athlete with an accepted justification covering the day counts as marked (DEV-212). `/atribuicoes/:id` gets a
  "Chamada" section with the same button.
- **`/chamada/:assignmentId`** (new): header with the training, group, date and time; counters
  (presentes, faltas, justificados, sem marcação); one row per athlete with three large buttons
  P / F / J and the badges of M6-D15; "Marcar todos presentes"; "Incluir atleta" (picker) and
  "Remover da chamada" (reason) when online; the save state ("Salvo", "Salvando…", "N pendentes",
  "Sem internet: as marcações ficam guardadas neste aparelho"); the "não enviadas" list. Designed
  for one-hand use.
- **Global banner** in the app shell while the offline queue has marks: "N marcações aguardando
  internet", linking to the roll call.
- **`/frequencia`** (coach, management): month picker, group filter, the report (M6-D20) with
  below-threshold rows first and highlighted, "Exportar CSV", the month status and, for
  management, "Reabrir mês" (reason) or "Fechar mês"; tab "Justificativas" with the pending queue
  (accept, refuse with note, open the attachment). Nav item "Frequência" with a badge of pending
  justifications the user can decide.
- **"Minha área" → Frequência** (athlete, guardian): month percentage, each day with its sessions
  and status, "Enviar justificativa" (date or period, reason, attachment), the list of
  justifications with status and decision note, cancel while pending. The same view as a
  "Frequência" tab on the athlete profile for coaches and management, with "Enviar justificativa".
- **Configurações → Frequência e avisos** (management, admin): M6-D23.

## 5. API surface

| Route | Purpose |
| --- | --- |
| `POST /assignments/:id/attendance` | Open the roll call → 201 new, 200 existing (M6-D4, D5); 409 `attendance_not_open_yet`, `attendance_month_closed` |
| `GET /assignments/:id/attendance` | The session with its records (athlete, name, status, effective status, marked at/by, added, justification badge) → 200; 404 `attendance_not_open` when there is none |
| `PUT /attendance/sessions/:id/records` | Batch marks (M6-D7) → 200 `{ applied: [...], stale: [...], rejected: [...] }`; 409 `attendance_month_closed` for the whole batch |
| `POST /attendance/sessions/:id/athletes` | `{ athleteId }` → 201 (M6-D9); 409 `athlete_inactive`, `athlete_already_in_session` |
| `POST /attendance/sessions/:id/athletes/:athleteId/remove` | `{ reason }` → 204 (M6-D9) |
| `GET /assignments/week` (M5, extended) | Each item gains `attendance: { sessionId, marked, expected } \| null` |
| `GET /athletes/:id/attendance?month=YYYY-MM` | The athlete's month: summary (M6-D18), days (M6-D17) with sessions |
| `GET /attendance/report?month=&groupId=` | M6-D20; `GET /attendance/report.csv` same query |
| `GET /attendance/months/:month` | Status (open, closed, reopened), close date, reopenings with their changes |
| `POST /attendance/months/:month/reopen` | `{ reason }` → 201 (M6-D12); 409 `attendance_month_open`, `attendance_month_already_reopened` |
| `POST /attendance/months/:month/close` | Close an active reopening → 204; 409 `attendance_month_not_reopened` when the month has no active reopening |
| `POST /athletes/:id/attendance/justifications` | Multipart like athlete documents: fields + optional file → 201 (M6-D14); 409 `attendance_month_closed`; 400 period rules |
| `GET /athletes/:id/attendance/justifications` | The athlete's justifications, newest first |
| `GET /attendance/justifications?status=pending` | The decider's queue (scoped by M6-D19) |
| `POST /attendance/justifications/:id/decision` | `{ decision: 'accepted' \| 'refused', note? }` → 200 |
| `DELETE /attendance/justifications/:id` | Cancel own pending → 204; 409 `justification_decided` |
| `GET /attendance/justifications/:id/file` | Streams the file through the API after a permission check (files module, M4-D4) |
| `GET /settings/attendance`, `PATCH /settings/attendance` | M6-D23 |

Every route declares Zod schemas for input and every response status; the client is regenerated.

## 6. Schema (DBML v0.8, one migration)

- `attendance_status` enum: `present`, `absent`, `excused`. `justification_status` enum: `pending`,
  `accepted`, `refused`, `cancelled`. `file_kind` += `attendance_justification`.
- `attendance_sessions`: `id`, `assignment_id` (FK, unique, not null in M6), `date` (copied from the
  assignment; the assignment's date is frozen once a session exists, M6-D24), `opened_by`,
  `opened_at`. Index on `date`.
- `attendance_records`: PK (`session_id`, `athlete_id`), `status` (nullable), `note` (nullable,
  for "Afastado"), `marked_at`, `marked_by`, `added` (bool, default false), `removed_at`,
  `removed_by`, `removed_reason`. CHECK: `marked_at` and `marked_by` both null or both set; removal
  columns all null or all set. Index on `athlete_id`.
- `attendance_justifications`: `id`, `athlete_id`, `from_date`, `to_date`, `reason`, `file_id`
  (nullable, unique), `status`, `submitted_by`, `submitted_at`, `decided_by`, `decided_at`,
  `decision_note`. CHECKs: `to_date >= from_date`, `to_date - from_date <= 30`; decided columns set
  exactly when status is `accepted` or `refused`. Index on (`athlete_id`, `from_date`, `to_date`)
  and on `status`.
- `attendance_month_reopenings`: `id`, `month` (date, first day of the month), `reason`,
  `reopened_by`, `reopened_at`, `closes_at`, `closed_at`, `closed_by`. Partial unique index: one row
  per month with `closed_at` null.
- `scheduled_runs`: `job`, `period`, `ran_at`; PK (`job`, `period`).
- `foundation_settings.notice_email` (varchar, nullable).
- No foreign key cascades. No backfill.

## 7. Tasks, order and interfaces

Each task is one Linear issue, one branch (the issue ID), one PR into `dev`. Issue IDs in §9.

### Phase A — foundations

**M6-0 · Spec.** This file into `docs/superpowers/specs/`, and the system spec §4.6 updated (no
longer provisional on the points decided here; weekly email replaced by the monthly one; §4.11
notice email). Docs-only PR, merged first.

**M6-1 · Schema.** §6 in one migration, DBML v0.8. Schema-only PR. No other M6 task changes the
schema. Produces: table exports in `apps/api/src/db/schema/`.

**M6-2 · Shared rules.** Parallel with M6-1. `effectiveStatus` (M6-D15), `dailyFrequency`
(M6-D17), `monthlySummary` and `isBelowThreshold` (M6-D18), `monthCloseAt(month)` and
`isMonthOpen(month, now, activeReopening)` in Rio Verde (M6-D11, D12), justification period rules
(M6-D14), Zod schemas for marks and justifications, pt-BR labels for statuses and the new audit
actions. Table tests at month and day edges (day 5 23:59:59 vs day 6 00:00 in Rio Verde, a period
crossing months, 0 denominator, rounding 59.5 %).

**M6-3 · Permissions.** §4.1 policies (`attendance`, `attendanceJustifications`,
`attendanceMonths`, `settings`), matrix unit tests with denied cases; updates the
`permissions-rbac` skill. Needs DEV-184 merged (assignment managers).

### Phase B — API

**M6-4 · Roll call API.** Open, read, batch marks with last-write-wins (M6-D4 to D10), add and
remove, month gate, audit, the `attendance` summary on the week items, and the M5 guard
(M6-D24). Produces: session routes in the client.

**M6-5 · Justifications API.** Submit with file, list per athlete, decider queue, decide, cancel,
download, effective status in the session read (M6-D14, D15). Produces: justification routes.

**M6-6 · Frequency, report, months and settings API.** Athlete month, report and CSV, month status,
reopen and close with the change list, settings (M6-D11, D12, D17 to D20, D23). Produces: those
routes.

**M6-7 · Monthly email.** Scheduler, `scheduled_runs`, catch-up, the `attendance_monthly` template
(HTML and text), queued in the same transaction as the run (M6-D21, D22). Uses the report
computation of M6-6.

### Phase C — panel

**M6-8 · Panel roll call with offline queue.** `/chamada/:assignmentId`, the IndexedDB store and
queue, sync, the global banner, the "não enviadas" list, the entries from "Minha semana" and
`/atribuicoes/:id`, the cached user for this route only and the per-user queue (M6-D6 to D9, D13, D15). Tests: queue
survives a reload; "Salvo" only after the server's answer; a refused mark stays listed; stale
answers show the winning value.

**M6-9 · Panel justifications and "Minha área" → Frequência.** The athlete month view (also as a
profile tab), the justification form with attachment, the list, cancel; the decider queue.

**M6-10 · Panel report, months and settings.** `/frequencia`, CSV download, reopen and close with
reason, reopenings and their changes, Configurações → Frequência e avisos, nav badge.

### Phase D — proof and rollout

**M6-11 · E2E.** A coach opens today's roll call, goes offline (Playwright offline mode), marks
everyone present and one absent, reloads the page still offline (marks are still pending), goes
online and sees "Salvo"; the guardian of the absent athlete sends a justification with a file; the
coach accepts it; the report shows the athlete as excused and the right percentage; a coach of
another group gets 404 on the session.

**M6-12 · Staging (Mateus).** Promote; take a roll call on a real phone with mobile data turned off
after opening it; send and accept a justification; check the report and the settings screen.

### Dependency map

| Task | Blocked by |
| --- | --- |
| M6-0 | — |
| M6-1, M6-2 | M6-0 |
| M6-3 | M6-1, DEV-184 |
| M6-4 | M6-2, M6-3 |
| M6-5 | M6-4 |
| M6-6 | M6-5 |
| M6-7 | M6-6 |
| M6-8 | M6-4, DEV-185 |
| M6-9 | M6-5, M6-8 |
| M6-10 | M6-6, M6-9 |
| M6-11 | M6-7, M6-10 |
| M6-12 | M6-11 and the milestone review fixes |

## 8. Execution and agents

As in M5 §8: one backend and one frontend subagent at a time on disjoint files; `task-intake`
first; failing tests first, pasted in the PR; branch = issue ID; PR into `dev`; no AI attribution;
no waiting on CI (one PR query after the push). Backend lane: M6-1 ‖ M6-2 → M6-3 → M6-4 → M6-5 →
M6-6 → M6-7. Frontend lane: M6-8 (after M6-4 and DEV-185) → M6-9 → M6-10. Then M6-11, the milestone
review and its fixes, and M6-12. Claude reviews every PR with mutation checks on the month gate,
the last-write-wins rule, the scopes of §4.1 and the frequency math.

## 9. Issues

Created 2026-12-04.

| Task | Issue | Title | Model | Labels |
| --- | --- | --- | --- | --- |
| M6-0 | DEV-186 | Land the M6 attendance spec and update the system spec | Haiku | docs |
| M6-1 | DEV-187 | Attendance schema: sessions, records, justifications, month reopenings, scheduled runs | Sonnet | db |
| M6-2 | DEV-188 | Shared attendance rules: effective status, daily and monthly frequency, month close, justification periods | Sonnet | contracts |
| M6-3 | DEV-189 | Attendance permissions: roll call, justifications, months and settings policies | Opus | api, security |
| M6-4 | DEV-190 | Roll call API: open with frozen list, batch marks with last-write-wins, add and remove athletes, month gate | Opus | api, security |
| M6-5 | DEV-191 | Justifications API: submit with attachment, decider queue, accept or refuse, cancel, download | Opus | api, security |
| M6-6 | DEV-192 | Frequency API: athlete month, report and CSV, month status, reopen and close, attendance settings | Opus | api, security |
| M6-7 | DEV-193 | Monthly attendance email on day 6: scheduler, run ledger, catch-up, template | Sonnet | api |
| M6-8 | DEV-194 | Panel roll call with offline queue: /chamada, IndexedDB queue, sync, pending banner | Opus | web |
| M6-9 | DEV-195 | Panel justifications and "Minha área" → Frequência | Sonnet | web |
| M6-10 | DEV-196 | Panel frequency report, month reopen and close, settings "Frequência e avisos" | Sonnet | web |
| M6-11 | DEV-197 | E2E: offline roll call, justification accepted, report percentage | Sonnet | web |
| M6-12 | DEV-198 | Staging check of attendance on a real phone | Haiku | infra, needs-human |

## 10. Definition of done

- Every route in §5 has integration tests, including 401, 403/404 and "database unchanged" denied
  cases; every policy has matrix unit tests; the pure rules have table tests at the edges of §7
  M6-2.
- No anti-goal in §2 is violated (the milestone review checks each one).
- CI green; `pnpm api:check` clean; E2E M6-11 passes on mobile and desktop.
- On staging (M6-12): a roll call taken with mobile data off after opening arrives intact.
- System spec and DBML updated (M6-0, M6-1).

## 11. Left to the builder

Component layout within `brand-guidelines` and `web-feature-structure`; exact pt-BR copy within
`ui-language-ptbr`; the IndexedDB wrapper (a small dependency such as `idb-keyval` or the raw API);
batch size of the sync; the email's HTML layout; index names; page sizes.

## 12. Waiting for Mateus

**Decided by Mateus (2026-12-04):** answered-then-left athletes are expected (M6-D5); only roll
calls count (M6-D2); justifications need a coach's or management's acceptance (M6-D14); month close
on day 5 and reopening by management or admin with a reason shown in the report (M6-D11, D12); a
justification sent in time is decided after the close (M6-D11); visibility as in M6-D19; only the
monthly email, on day 6, to a notice email in the settings (M6-D21); offline roll call, option B
(M6-D6).

**Approved by Mateus (2026-12-04), from Claude's proposals:** reopening lasts 7 days or until
"Fechar mês" (M6-D12); a coach marks "justificado" directly (M6-D13); athletes on leave enter as
excused "Afastado" (M6-D5); justifications submitted by a coach of the athlete or management are
accepted at once (M6-D14); the builder-check calls (inactive athletes left out, personalized athletes
in the group roll call, cached user for the offline roll call only, per-mark results, every write of
a reopened month audited, one percentage per athlete, outbox payload trimmed after sending).

**Still open (constants only):** a justification covers at most 31 days and may be sent up to 60
days ahead (M6-D14). Build with these values; Mateus may change them.

## 13. Amendments from M7

Amended by M7 (approved 2026-12-07). The full rules are in
[`2026-12-07-m7-calendar-and-competitions-design.md`](2026-12-07-m7-calendar-and-competitions-design.md),
section 7.3. The decisions above are not rewritten; read them together with these notes:

- **M6-D1:** a session is a roll call opened on a scheduled training, or on one day of an event marked "Conta na frequência".
- **M6-D3:** for an event session, the managers are management, admin and any coach.
- **M6-D4:** for an event, the roll call opens from that event day on (M7-D33).
- **M6-D5:** for an event, the frozen list is the one of M7-D33, then the same adjustments.
- **M6-D6:** also `/chamada/evento/:eventId/:date`, with no IndexedDB version change (M7-D34).
- **M6-D16** is replaced by M7-D33.
- **M6-D17:** event sessions count only while the event counts and is not cancelled (M7-D35).
- **M6-D19, D20:** event sessions appear in the athlete's month and the report with the event's title; coaches read event sessions (any coach manages them).
- **M6-D24:** its counterpart for events is M7-D36.

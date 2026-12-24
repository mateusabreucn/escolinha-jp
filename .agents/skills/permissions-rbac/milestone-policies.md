# Attendance and events policies (M6, M7)

Detail for the `permissions-rbac` skill. Sources: M6 spec §4.1
(`docs/superpowers/specs/2026-12-04-m6-attendance-design.md`), M7 spec §4.1
(`docs/superpowers/specs/2026-12-07-m7-calendar-and-competitions-design.md`). Each policy file's
doc comment is the per-action reference; this page is the map.

## Attendance (M6 spec §4.1)

- `attendance.open` (`AssignmentRef`), `.mark`, `.manageAthletes`, `.read`
  (`AttendanceSessionRef { sessionId, assignment }`): `managesAssignment`, nothing else. Event
  roll calls (M7) are below.
- `attendance.readAthlete`, `attendanceJustifications.read` (`AthleteRef` or the loaded
  justification): staff, self, linked guardian, coach of the athlete (health tier, M6-D19).
- `attendance.report`: `{ kind: 'report' }` staff and coaches; each row
  `{ kind: 'athlete', athleteId }` staff or a coach of that athlete. The API keeps the rows `can()`
  allows; it never reads `coachedAthleteIds` itself.
- `attendanceJustifications.submit` (`AthleteRef`): readers above. `justificationSubmitOutcome`
  answers `accepted` (staff, coach of the athlete, even if also family), `pending` or `denied`;
  the API stores that status. `decide` (`AttendanceJustificationRef`): staff and coach of the
  athlete, never on a `cancelled` one. `cancel`: the submitter, while `pending`, and only if they
  still read the athlete (an unlinked guardian or ex-coach cannot).
- `attendanceMonths.reopen`, `.close`, `settings.readAttendance`, `.updateAttendance`: staff.
- The panel gets flags for coach-of-athlete answers (`can()` says no there, M5-D1).

## Events, competitions and marks (M7 spec §4.1)

"Event staff" (`isEventStaff`) = management, admin and **any** coach: they see every event. Time
windows (until the start, the last day, cancelled) are business rules in `events/windows.ts` and
answer 409 in the service; the rules below only decide who. Every ref must be whole: a missing or
empty id, an unknown `access` or `enteredAs`, or a participant list that is not an array denies
everyone, admin included.

- **Refs** (`event-access.ts`). `EventRef { eventId, access, cancelled, participantAthleteIds }`:
  the service loads `participantAthleteIds` per actor (the athletes they act for that have a
  participation); the rule still checks each one is self or linked. `EventAthleteRef { athleteId,
eventId, access }` before a participation exists; `ParticipationRef` adds `participationId`;
  `ResultRef` adds `enteredAs`; `PersonalMarkRef { athleteId, enteredAs }`.
- `events.list` (no resource): every signed-in user; keep the rows `events.read` allows.
  `events.read`, `.readTemplate` (`EventRef`): event staff on all; everyone on an `open` event; an
  `exclusive` one only for the family of a participant. For anyone else it does not exist (404 on
  every route, absent from lists, agenda, ICS, notices). `events.manage` (create, edit, cancel,
  delete, template upload): management and admin.
- `eventParticipations.convoke`, `.readList` (`EventRef`), `.remove`, `.setDisciplines`
  (`ParticipationRef`): event staff. `.readChecklist` (`EventRef`): management and admin, **never
  a coach**. `.join` (`EventAthleteRef`): the athlete or a linked guardian, `open` events only.
  `.rsvp` (`ParticipationRef`): event staff and the family; `rsvpAnswersAs` says `staff` (any
  time, audited) or `family` (until the start) for `rsvpProblem`. A coach who is also the guardian
  answers as staff.
- `travelAuthorizations.upload`: management, admin, a **linked guardian**; never the athlete (any
  age), never a coach. `.read`: management, admin, the athlete, linked guardians. `.review`:
  management and admin. All take the loaded `ParticipationRef`.
  `.reviewQueue` (no resource): management and admin.
- `competitionResults.record` (`ParticipationRef`): event staff; the family on their athlete.
  `.update`, `.delete` (`ResultRef`): event staff on any row; the family on `enteredAs = family`
  rows only (403 `result_staff_entered`). `.readEvent` (`EventRef`): event staff; the family
  through their own participations (the service returns only those rows).
- `personalMarks.create` (`AthleteRef`), `.update`, `.delete` (`PersonalMarkRef`): management,
  admin and a **coach of the athlete** on any mark; the family on `enteredAs = family` marks (403
  `mark_staff_entered`). `trainingMarks.review` (`AthleteRef`): management, admin, coach of the
  athlete; never family.
- `trainings.linkDiscipline` (`TrainingRef`): the training's editors (staff, the owner), also
  after the content lock.
- `athleteMarks.read`, `athleteCbat.read`, `athleteEvents.read` (`AthleteRef`): staff, family,
  coach of the athlete. `athleteMarks.setHighlights`, `athleteCbat.update`: staff and family.
  `athleteCbat.readSusCardNumber`: staff and family, never a coach (the CPF's rule); without it the
  API answers the coach view.
- **Event roll calls.** `attendance.open` takes an `AssignmentRef` or an event day
  `{ kind: 'event', eventId }`; `.mark`, `.manageAthletes`, `.read` take a training session
  (`{ sessionId, assignment }`, `kind` left out or `'training'`) or an event session
  `{ kind: 'event', sessionId, eventId }`. `managesSession`: the assignment's managers for a
  training, event staff for an event. Any other `kind` denies.
- `calendarFeed.manage` (no resource): every signed-in user, on their own link.
- `ownPhoto.read`, `.update`, `.remove` (`{ personId }`): the person themself, whatever their roles,
  and nobody else, admin included. The routes (`/me/photo`) take no id. It is the same photo as the
  athlete profile's, which others reach only through `athletes.read` and `athletes.updatePhoto`.
  `settings.readCompetitions`, `.updateCompetitions`: management and admin.
- **Coach of the athlete in the panel.** The panel has no `coachedAthleteIds`, so the
  coach-of-athlete branches of `personalMarks.*`, `trainingMarks.review`, `athleteMarks.read`,
  `athleteCbat.read` and `athleteEvents.read` answer no there: the API sends `canEdit` and similar
  flags (§4.1).
- **Roles add up.** A coach who is a guardian of another athlete keeps only coach reach on the rest
  and family rights (own rows) on that child; an athlete who also coaches still cannot upload their
  own authorization; an athlete who is also management can.

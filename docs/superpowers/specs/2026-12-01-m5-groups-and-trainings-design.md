# M5 — Groups & Trainings (milestone spec)

> **Status:** approved by Mateus · **Date:** 2026-12-01 · **Window:** Tue 12-01 – Wed 12-02 (Mateus's
> plan; the Linear target date stays as planned)
> **Parent:** `2026-11-12-escolinha-jp-system-design.md` (§3.3 permissions and tiers, §4.5 groups
> and trainings, §4.6 attendance, which M6 builds on M5's assignments)
> **Builds on:** `2026-11-24-m4-enrollment-and-athletes-design.md` (athletes, catalogs, files,
> derived roles, "Minha área")
> **Data model:** `docs/database/schema.dbml` v0.6 → v0.7 (tables `coaches` … `training_item_results`)
> **Execution:** an orchestrator session runs the issues below with subagents. This spec doubles as
> the plan: §7 gives the order and the interfaces each task produces. No separate plan document.

## 1. Goal

At the end of M5, a coach builds groups of athletes, writes a training once (blocks of exercises,
or a PDF) and gives it to one or more groups or to a single athlete on a date. Each athlete and
their guardians see, on the phone, that week's trainings that reach them, and the athlete answers
each one: done or not, effort, mood, pain, a comment, and the times or marks of the exercises the
coach asked to record. The coach reads those answers per training.

**Why now:** M5 is on the critical path (M1 → M3 → M4 → M5 → M6). M6 turns every assignment into
a roll-call session, and M7 convokes groups. Coaches have had no access to athletes until now
(M4-D7); M5 gives them that access, scoped to the athletes they actually train.

**Provisional model.** The system spec marks groups and trainings `[PROVISIONAL]` and asked for the
client's validation before M5. Mateus decided to build M5–M7 first and show the client afterwards
(2026-11-30). The model below follows the system spec as written; any change after the client's
feedback becomes a follow-up issue in M10.

## 2. Scope

**In M5:**

- Coach profiles (`coaches`), created when a user holds the `coach` role.
- Groups: name, colour, recommended level, category and modalities (hints only), coaches (lead or
  assistant), roster with join and leave dates, "suggest members", deactivate.
- Coach access to athletes: the coached athletes' profile and health (read only), and a slim
  athlete picker to add anyone to a group.
- Trainings: prescribed (blocks → items) or a PDF; library of every coach's trainings; duplicate.
- Assignments: a training to a group or to one athlete, on a date with optional times and
  location; exclusions; "customize for one athlete".
- Weekly views: the coach's week (their assignments) and the athlete's week ("Minha área" →
  Treinos), for athletes and guardians.
- Feedback: one per athlete per assignment, with per-repetition results for items marked
  `records_result`; the coach's view of the answers per assignment.
- `parseMark` / `formatMark` in `@escolinha/shared` (M7 reuses them for competition results).
- E2E: coach creates a group and a training, assigns it, the athlete answers, the coach reads it.

**Not in M5:** roll call and attendance (M6; an assignment becomes a session there); events and
convocations (M7); per-exercise progress charts and personal records (M7, which owns marks and
records; M5 stores the results they will read); email, push or WhatsApp notifications about new
trainings or comments (M5-D22); the WhatsApp-like chat (refinement after delivery, M5-D12); recurring assignments (M5-D8); coaches
reaching socioeconomic data or documents (never, system spec §3.3).

**Anti-goals** (a failure even if it "works"):

- A coach reading the profile or health of an athlete who is not in one of their groups and has
  no individual assignment of theirs, by id guessing, a list filter or a training's roster.
- A coach ever receiving socioeconomic data, documents, guardians' CPF or an athlete's CPF.
- An athlete or guardian seeing a training that does not reach them (another group's, another
  athlete's individual one, or a group assignment they were excluded from).
- Feedback sent for another athlete, for an assignment that does not reach that athlete, or a
  second feedback for the same assignment.
- Editing a training silently changing what athletes already answered against (results pointing
  at items that no longer exist or mean something else).
- Pain location and comments in logs, audit values or error messages (one exception: the audit row
  of a comment edit or delete keeps the previous text, M5-D23).
- A comment thread read or written by anyone outside the athlete, their guardians, the
  assignment's managers and management; a guardian writing in it while the athlete can log in.
- Removing an athlete from a group erasing the history M6 needs (who was in the group on a date).

## 3. Decisions

From the system spec (not reopened): groups are rosters with hints that never restrict
membership; several coaches per group; a training is content and an assignment is who and when;
exclusions; customize clones, assigns and excludes; duplicate copies; who sees what; one feedback
per athlete per assignment; any coach creates trainings, a coach edits only their own, management
edits any; coaches see health of athletes in their groups, never socioeconomic data.

Made for M5 (tech lead's calls, reviewable by Mateus; the ones marked ★ need his explicit yes):

| # | Decision |
| --- | --- |
| M5-D1 ★ | **Which athletes a coach reaches.** A coach *coaches* an athlete when the athlete is a current member of a group the coach is on (lead or assistant), or has an individual assignment, dated today or later, that the coach created. For those athletes the coach reads the profile (personal and sport data, without CPF and RG), the health tab and the guardians' names and phones (to reach a family at training time), all read only. Never socioeconomic data, documents or the history tab. **Coach projection** (Mateus, 2026-12-01; separate response schemas tagged `view: coach`, the full ones `view: full`): the profile has exactly name, photo (`hasPhoto`), birth date, sex, computed category, level, modalities, status and the athlete's phone, plus `id`; never CPF, RG, contact email, address, school or sizes. The list rows: name, photo, category, level, modalities, status. Guardians: name, relationship and phone, plus `personId`. Health: the same tier as everyone who reads it. **Consequence to accept:** since coaches may add anyone to a group (system spec §4.5) and give an individual training to any athlete, a coach can make any athlete "coached" and so read their health. The controls are the audit (`group.member_add`, `assignment.create` name the coach) and management's view of every group; the alternative is that only management adds athletes to groups and gives individual trainings, which slows coaches down. Loaded per request as `actor.derived.coachedAthleteIds`, like the M4 lists (M4-D6). A coach who is also a guardian keeps the guardian rights on their own child. Only active groups count (a reactivated group counts again) and an `inactive` athlete is never coached, through a group or an individual assignment; `on_leave` athletes are (tech lead's call, 2026-12-01). |
| M5-D2 ★ | **Athlete picker.** To add someone to a group, a coach needs to find athletes outside their groups. `GET /athletes/picker` (action `athletes.pick`, coaches, management, admin) lists active athletes with name, computed category, level and modalities only: no contact, no birth date, no photo. Search by name, filters by category, level and modality. It is not the athletes list: that one stays management and admin. |
| M5-D3 ★ | **Who creates groups.** Management, admin and any coach. A coach who creates a group becomes one of its coaches. The group's coaches and management edit it, manage its roster and its coaches, and deactivate and reactivate it. A group with no coach is allowed (management may create one first and add coaches later). **Amended (Mateus, 2026-12-03, DEV-181):** lead and assistant no longer differ: every coach of a group has the same rights, there is no "at least one lead" rule, and the `group_coaches.role` column was dropped later (DEV-321, migration 0015; the request no longer takes a role). **Assume the group:** any user with the coach role adds themself to any active group (`POST /groups/:id/assume`, action `groups.assume`), for instance to replace a colleague; it never adds or removes anyone else, a caller already on the group gets it back unchanged, and it is audited as `group.coach_add` in the same transaction. Management and admin without the coach role use the coaches list instead (403). A coach with no `coaches` row (every grant path creates one, M5-D21) gets 409 `coach_profile_missing`. |
| M5-D4 | **Coach profile.** `coaches` row (CREF and bio optional) created in the same transaction that grants the `coach` role (M3 users route), and backfilled by the migration for users who already hold it. Removing the role keeps the row (history), and an ex-coach loses coach access because the policies check the stored role. Groups list coaches from active users with the role. |
| M5-D5 | **Trainings library.** Every coach, management and admin see every training (a shared library to reuse); only the owner and management/admin edit it. Athletes and guardians see a training only through an assignment that reaches them (M5-D9). Only users with the `coach` role create trainings (the owner must be a coach, DBML `trainings.coach_id`); management who also coach hold both roles. |
| M5-D6 | **Editing after answers.** While no feedback exists for any of its assignments, a training's content (mode, blocks, items, PDF) is edited freely, as a full replace of the blocks and items. After the first feedback the content is locked: `PUT /trainings/:id/content` answers 409 `training_has_feedback`, and the panel offers "Duplicar para editar". Title, goal and notes stay editable. This keeps every recorded result pointing at the item it answered. |
| M5-D7 | **Results need a measurement.** An item with `records_result` must say what it measures: `result_measurement` = `time`, `distance` or `height` (the M7 `measurement` enum), new nullable column on `training_items`, CHECK that it is set exactly when `records_result` is true. Results are typed as people write them and stored twice: `result_text` as typed, `result_value` normalized (ms for time, mm for distance and height). `parseMark(text, measurement)` in `@escolinha/shared` accepts `12"5`, `12.5`, `12,5`, `1'05"3`, `1:05.3`, `1:05,30` for time and `5,20`, `5.20`, `5,20m` for distance and height (metres); a whole number of 1 to 3 digits is also accepted (`12` s, `5` m) and smart punctuation (`”`, `’`) counts as `"` and `'` (tech lead's call, 2026-12-01); anything else is 400 `invalid_mark` naming the item and repetition. `formatMark` prints times under 60 s as `12"50` and from 60 s on as minutes and seconds with a comma, `1:05,30` (DEV-181); distances and heights as `5,20 m`. One result per repetition, `set_number` from 1 to the item's `sets` (1 when `sets` is empty); empty repetitions are allowed (a partial answer). |
| M5-D8 | **Assignments.** One assignment = one training, one target (a group **or** one athlete), one date, optional start and end time (end after start) and an optional active location. No recurrence in M5: "repeat next week" is a second assignment, and the panel offers "Atribuir de novo" pre-filled. Past dates are allowed (recording what happened). Any training in the library may be assigned, not only one's own. **Who manages an assignment** (create, edit, delete, exclude, customize, read answers, reply): for a group target, the group's coaches and management; for an athlete target, the coach who created it and management. Owning the training gives no right over assignments made by others, so a coach never reaches the athletes of a group they do not coach. Any coach may create an individual assignment (M5-D1); editing or deleting an assignment that has feedback answers 409 `assignment_has_feedback`. An athlete target must be active; a group target must be active. **Amended (Mateus, 2026-12-04, DEV-184):** coaches have no distinction at all. The managers of an individual assignment are management and admin, the coach who created it (while they hold the coach role), and **every coach who coaches that athlete today** (`coachedAthleteIds`, M5-D1). One shared rule (`managesAssignment`) drives read, edit, delete, exclusions, reading answers, comments as staff, the seen marker and "Minha semana", so a coach who takes over a group handles the trainings another coach personalized for its athletes. A coach who neither coaches the athlete nor created the assignment gets 404; one who stops coaching the athlete loses it unless they created it; an ex-coach gets nothing. Editing the copied training's content keeps the trainings rule (owner and management, M5-D5). Since M5-D1 counts individual assignments a coach created from today on, creating one for an athlete makes that coach a manager of the athlete's other individual assignments too (accepted with the same controls as M5-D1; Mateus, 2026-12-04). The panel never receives `coachedAthleteIds`, so it cannot evaluate this rule itself: `GET /assignments/:id` carries `canUpdate` and `canDelete`, computed by the API with `can()` for the caller (`assignments.update`, `assignments.delete`), and the panel shows "Editar" and "Excluir" from them (and still hides both on `hasFeedback`, since the 409 rule is unchanged). The API stays the authority. |
| M5-D9 | **Who an assignment reaches** (one function, used by every read and by feedback): a group assignment reaches each athlete with a group membership open on the assignment's date (`joined_at ≤ date` and (`left_at` empty or `left_at > date`)), minus the assignment's exclusions; an individual assignment reaches its athlete. Dates are calendar dates in Rio Verde (America/Sao_Paulo), as `isMinorOn`. Status: `active` and `on_leave` athletes are reached on any date (M6 marks an athlete on leave as excused or absent); `inactive` athletes are reached on dates up to today (history) and never on future dates. The picker (M5-D2) and "add member" offer `active` and `on_leave` athletes. **Amended (Mateus, 2026-12-03, DEV-181):** an assignment also always reaches an athlete who already sent an answer to it, whatever happened to the membership afterwards (removed today, backdated, or the stay deleted as a same-day undo). The athlete's week, the answer routes, the training read, the seen marker, the coach's screen, the week counts and `athletesReachedBy` all use this one function, so they agree. It widens nothing else: an athlete who did not answer is reached only through a membership or an individual assignment, and an exclusion still wins over an answer (the API refuses to exclude an athlete who answered, so both only meet through a race). The coach's access to the athlete's profile (M5-D1) does not change: it follows memberships. |
| M5-D10 | **Exclusions and customize.** The assignment's managers exclude any reached athlete with an optional reason, and restore them. "Customize for one athlete" runs in one transaction: duplicate the training (owner = the acting coach, `source_training_id` = the original), assign the copy to the athlete on the same date, time and location, and exclude the athlete from the group assignment with reason `customized`. Refused with 409 `athlete_not_reached` if the athlete is not reached, and 409 `assignment_has_feedback` if that athlete already answered the group assignment. A non-coach (management only) cannot customize, since the copy needs a coach owner; the panel hides the button. **Restore after customize (DEV-181):** restoring an exclusion with reason `customized` answers 409 `customized_training_exists` while an individual assignment of that athlete, on the same date, uses a copy of the group assignment's training (`source_training_id`); the message asks to delete the personalized training first. Two trainings on one day stay allowed otherwise (no uniqueness rule). **Amended (DEV-184): counting rule.** The restore is refused only while the athlete's individual assignments on that date that use a copy of this training are at least as many as the athlete's `customized` exclusions from group assignments of this training on that date, the one being restored included. Each copy stands in for one group assignment, which is not recorded, so only the counts are compared: with two groups personalized on the same day and one copy deleted, either restore passes once and the other stays refused. Manual exclusions and other athletes, dates and trainings never count. The restore locks the assignment row and then the athlete row (`FOR NO KEY UPDATE`, which also waits for a "Personalizar" of that athlete), so two restores of one athlete from two groups count one after the other. **Where the copy is:** `GET /assignments/:id` lists each exclusion with `personalized: { assignmentId, hasFeedback, canOpen } \| null`: for a `customized` exclusion, the athlete's individual assignment on that date that uses a copy of this training, whether the athlete answered it, and whether the caller may open it (`canOpen` = `can(actor, 'assignments.read', copy)`; false when the caller neither coaches the athlete any more, for example after the athlete left the group or became inactive, nor created the copy, and then the copy's `GET` answers 404). When several copies exist, the first one, earliest created, that the caller may open is given; only when none is open to them, the earliest with `canOpen: false`. Null when none is left and for every other reason. Only the assignment's managers read that route. |
| M5-D11 | **Duplicate.** Copies title (with " (cópia)"), goal, notes, mode, blocks, items and the PDF reference (the same file, not a new upload); never assignments or feedback. Owner = the acting coach; `source_training_id` = the original. |
| M5-D12 | **Comments under each answer, no chat yet** (Mateus, 2026-12-01). Each feedback opens a comment thread once the athlete has sent the answer: the athlete, any linked guardian, the assignment's managers (M5-D8) and management post plain-text comments (up to 2000 characters), oldest first, each with the author's name (`{ userId, name }`; no derived role, Mateus 2026-12-02). A linked guardian reads every thread of the athlete but posts only while the athlete has no active login (no `active`, non-deleted user: no user, invite not accepted, deactivated or deleted); otherwise 403 `comment_read_only` (DEV-172). Table `training_feedback_comments` (`id`, `feedback_id`, `author_user_id`, `body`, `created_at`, `edited_at`, `deleted_at`, `deleted_by`). No notification in M5 (M5-D22). A real chat between coaches and athletes (WhatsApp-like, quoting a training in the conversation) is a refinement after the delivery, recorded in the system spec §11, and not built now. Editing and deleting comments: M5-D23. |
| M5-D13 | **No answer deadline** (Mateus, 2026-12-01). The athlete (self, M4 sense, including a minor with a login) or any linked guardian answers from the assignment's date on, with no end; before the date the form is closed (409 `feedback_not_open`). Nobody else writes the answer. `completed` is required; effort (RPE 1–10), mood, pain (and its location, only when there is pain) and comment are optional; results only for `records_result` items of that training. A guardian answers for each linked athlete separately. `submitted_by` keeps the last writer. The answer can be replaced at any time from the date on (M5-D23). |
| M5-D14 | **Who reads feedback.** The athlete and linked guardians read their own. The assignment's managers (M5-D8) read every answer to that assignment. Pain location and comment are health-adjacent: they never enter logs, audit values or error messages, and the coach's answers screen is the only place they are listed. Exception (DEV-172): the audit row of a thread comment's edit or delete keeps its previous text, readable only through the admin audit report; the text still never reaches application logs or error messages. |
| M5-D15 | **Training PDFs.** Uploaded through `storeUpload` with a new `file_kind` value `training_pdf`; PDF only (type from the content), 10 MB. Downloaded through `GET /trainings/:id/pdf` by whoever may read the training (M5-D5 and M5-D9), streamed with the M4-D3 headers. Switching a training to `prescribed` keeps the file row (nothing is deleted). |
| M5-D16 | **Roster history.** Adding an athlete opens a membership (`joined_at` defaults to today, may be backdated, never in the future); removing sets `left_at` (defaults to today; `left_at > joined_at`; never after today, 400 `left_in_future`, DEV-181); re-adding opens a new row. At most one open membership per group and athlete (partial unique index, already in the DBML). An `inactive` athlete is not added (409 `athlete_inactive`). Deactivating a group closes nothing: its memberships stay open for history, and its future assignments are still shown; deactivated groups leave the default lists and cannot get new assignments. A stay removed on the day it started is deleted, not closed, as an undo of a wrong add (tech lead's call, 2026-12-01). |
| M5-D17 | **Suggest members.** `GET /groups/:id/suggestions` lists active athletes with no open membership in the group whose computed category equals the group's recommended category, whose level equals the recommended level, and who practise at least one recommended modality; each hint left empty is ignored; at most 50, by name. Recommended modalities live in the DBML's existing `group_recommended_modalities` table. |
| M5-D18 | **Audit** (`audit_logs`, existing helper): `group.create`, `group.update`, `group.deactivate`, `group.reactivate`, `group.coach_add`, `group.coach_remove`, `group.member_add`, `group.member_remove`, `training.create`, `training.update`, `training.duplicate`, `training.delete`, `assignment.create`, `assignment.update`, `assignment.delete`, `assignment.exclude`, `assignment.restore`. Feedback is not audited (the athlete's own answers, with `updated_at`); posting a comment is not audited (the comment itself is the record); `feedback_comment.update` and `feedback_comment.delete` are, with the previous text (M5-D23). pt-BR labels for each in the audit report. |
| M5-D19 | **Deleting.** A training with no assignments can be deleted (`training.delete`); otherwise 409 `training_in_use`. An assignment with no feedback can be deleted. Groups are never deleted, only deactivated. |
| M5-D20 | **Weeks.** Weeks run Monday to Sunday in Rio Verde. Week routes take `?week=YYYY-Www` (ISO week) and default to the current one. "Minha semana" shows a coach the assignments they manage (M5-D8); management without the coach role sees every assignment of the week, filterable by group. |
| M5-D22 | **Notifications about new trainings** (Mateus, 2026-12-01). No email in M5: Resend's free plan sends 100 emails a day, and one email per assignment to every athlete and guardian would pass that on a normal training day and push the invite and password emails out. The panel marks what is new instead: a badge on "Treinos" for trainings not opened yet and for unread comments (`training_views` per user and assignment, and the last read comment per user and feedback). Web push to the installed PWA (Android, and iPhone with the app on the home screen) comes with the chat in the refinement, since both need the same notification service. |
| M5-D23 | **Answer lock deferred; comments editable** (Mateus, 2026-12-02; replaces the 2026-12-01 rule that locked the answer after the coach's first comment). Nothing locks the answer for now: the athlete or a linked guardian replaces it at any time from the assignment's date on, comments or not, and there is no `feedback_locked` error; whether to lock it is DEV-171. Comments (DEV-172): the athlete, or a guardian allowed to post (M5-D12), edits or deletes their own comment until a coach, management or admin comment follows it in the thread, then 409 `comment_locked`. "Staff" there means positive evidence about the author: holds `admin`, `management` or `coach`, or has a `coaches` row (ex-coach); an author who is the athlete or a currently linked guardian writes as family even with a staff role, and anyone else (an unlinked guardian) is not staff. A later staff comment that was deleted still locks. A coach (any assignment manager) edits or deletes their own comment at any time while they manage the assignment. Admin and management delete any comment at any time but edit only their own (403 `comment_not_author`). A deleted comment stays in the thread with `deletedAt` and no body (blanked in the row) and cannot be edited or deleted again (409 `comment_deleted`); an edited one carries `editedAt`. Every edit and delete writes `feedback_comment.update` / `feedback_comment.delete` in the same transaction with the previous text. Deleted comments do not count as unread; an edit does not make a comment unread again. Comment writes on one answer run one after the other (the answer row locked `FOR NO KEY UPDATE`). |
| M5-D21 | **Coach row on every grant path.** The `coach` role is granted in more than one place in `users.service.ts` (invite and replace roles); each path creates the `coaches` row (M5-D4) in its transaction. |

## 4. Users, screens and permissions

### 4.1 Permission matrix (policies in `packages/shared/src/permissions/policies/`)

"Group coach" = a coach on that group. "Owner" = the training's coach. "Self" and "guardian" as in
M4. Admin holds every action. A coach-scoped rule is checked against loaded rows, never ids from
the URL alone.

| Action | Management | Coach | Self / guardian |
| --- | --- | --- | --- |
| `coaches.list` | yes | yes | — |
| `groups.list`, `.read` | yes | yes (all groups) | — |
| `groups.create` | yes | yes (becomes one of its coaches) | — |
| `groups.update`, `.manageCoaches`, `.manageMembers`, `.deactivate` | yes | group coach (lead and assistant alike, DEV-181) | — |
| `groups.assume` (add oneself to the group, DEV-181) | only with the coach role | yes, any active group | — |
| `athletes.pick` (M5-D2) | yes | yes | — |
| `athletes.read` (profile without CPF/RG), `athleteHealth.read`, `guardians.read` (name, phone) | (M4) | coached athletes (M5-D1) | (M4) |
| `athleteSocioeconomic.*`, `documents.*`, `athletes.readHistory` | (M4) | never | (M4) |
| `trainings.list`, `.read` | yes | yes | through an assignment that reaches them |
| `trainings.create`, `.duplicate` | needs the coach role | yes | — |
| `trainings.update`, `.delete` | yes | owner | — |
| `assignments.create`, `.update`, `.delete`, `.exclude`, `.customize` | yes (customize needs the coach role) | group target: group coach; athlete target: any coach creates; the creator and every coach of the athlete manage (M5-D8, DEV-184) | — |
| `assignments.read` (one assignment, its reached athletes) | yes | assignment managers (M5-D8) | — |
| `assignments.readWeek` | every assignment | the ones they manage, including the individual ones of athletes they coach (DEV-184) | — |
| `athleteWeek.read` | yes | coached athletes | yes |
| `feedback.submit` | — | — | yes (M5-D13) |
| `feedback.read` | yes | assignment managers (M5-D8) | own |
| `feedbackComments.read` | yes | assignment managers | own (after the answer is sent) |
| `feedbackComments.post` | yes | assignment managers | the athlete; a guardian only while the athlete has no active login (DEV-172) |
| `feedbackComments.edit` | own comment | own comment, while managing | own comment, while allowed to post, until a staff reply (M5-D23) |
| `feedbackComments.delete` | any comment | own comment, while managing | as `.edit` |

Reads of an athlete, group or training the actor can't see answer 404, not 403.

### 4.2 Screens

| Who | Screens in M5 |
| --- | --- |
| Coach, management | "Grupos" (`/grupos`, `/grupos/:id` with Atletas, Treinadores, Sugestões), "Treinos" (`/treinos` library, `/treinos/novo`, `/treinos/:id` editor and its assignments), "Minha semana" (`/semana`: the coach's assignments for the week, each opening the answers screen `/atribuicoes/:id`) |
| Coach | Athlete profile `/atletas/:id` in read-only mode for coached athletes, with Dados, Esporte, Saúde, Responsáveis (names and phones); "Atletas" in the menu lists coached athletes only |
| Athlete, guardian | "Minha área" → new tab **Treinos**: week navigator, cards per day, each opening the training and the feedback form |

Mobile first at 360 px; the training editor stacks blocks vertically and adds items with a bottom
sheet. Cards on mobile, table from `sm` up for lists (M4 rule). Every nav item and button follows
`can()`.

### 4.3 Default seed

None. Locations are added by management in "Configurações" (M4 screen); groups and trainings are
real data.

## 5. API surface

All under `/api`, shared error shape, every status declared, 401 without a session.

**Coaches and groups** (`groups` module):

| Method + path | Does |
| --- | --- |
| `GET /coaches` | Active users with the coach role: id, name |
| `GET /groups` | `?active`, `?mine=true` (groups I coach), search; with coach names and member count |
| `POST /groups` | Name, colour, recommended level, category, modality ids |
| `GET /groups/:id` | Group, hints, coaches with role |
| `PATCH /groups/:id` | Same fields as create |
| `POST /groups/:id/deactivate`, `/reactivate` | M5-D16 |
| `PUT /groups/:id/coaches` | Replace the coach list `[{ coachId, role? }]`; `role` optional and without effect (DEV-181), no lead rule |
| `POST /groups/:id/assume` | The calling coach joins the group's coaches (M5-D3, DEV-181) |
| `GET /groups/:id/members` | `?date=` (default today; who is in on that date) or `?history=true`; name, category, level, joined/left |
| `POST /groups/:id/members` | `{ athleteIds[], joinedAt? }`; 409 per athlete reported in the body (`already_member`, `athlete_inactive`) |
| `POST /groups/:id/members/:athleteId/leave` | `{ leftAt? }`; not after today (400 `left_in_future`) |
| `GET /groups/:id/suggestions` | M5-D17 |

**Athletes** (`athletes` module, extended): `GET /athletes/picker` (M5-D2); existing profile,
health and guardians reads accept coaches for coached athletes, with the M5-D1 projection
(`GET /athletes` for a coach returns coached athletes only, same projection).

**Trainings** (`trainings` module):

| Method + path | Does |
| --- | --- |
| `GET /trainings` | Library: search, `?mine=true`, owner name, mode, `inUse` |
| `POST /trainings` | Title, goal, notes, mode; content in the same body (blocks and items) or PDF later |
| `GET /trainings/:id` | Content with blocks and items in order |
| `PATCH /trainings/:id` | Title, goal, notes |
| `PUT /trainings/:id/content` | Full replace of mode, blocks and items (M5-D6) |
| `PUT /trainings/:id/pdf` | Multipart PDF upload (M5-D15) |
| `GET /trainings/:id/pdf` | Stream the PDF |
| `POST /trainings/:id/duplicate` | M5-D11 → 201 new training |
| `DELETE /trainings/:id` | M5-D19 |

**Assignments and weeks** (`trainings` module):

| Method + path | Does |
| --- | --- |
| `GET /trainings/:id/assignments` | Assignments of this training |
| `POST /trainings/:id/assignments` | `{ groupId \| athleteId, date, startTime?, endTime?, locationId? }` |
| `GET /assignments/:id` | Assignment, training summary, reached athletes with feedback status, exclusions with `personalized: { assignmentId, hasFeedback, canOpen } \| null` (M5-D10, DEV-184), `hasFeedback` (any answer, reached or not; DEV-181), `canUpdate` and `canDelete` for the caller (M5-D8, DEV-184) |
| `PATCH /assignments/:id`, `DELETE /assignments/:id` | M5-D8 |
| `POST /assignments/:id/exclusions` | `{ athleteId, reason? }`; `DELETE /assignments/:id/exclusions/:athleteId` restores (409 `customized_training_exists` under the counting rule, M5-D10 as amended by DEV-184) |
| `POST /assignments/:id/customize` | `{ athleteId }` → 201 `{ trainingId, assignmentId }` (M5-D10) |
| `GET /assignments/week` | `?week=`, `?groupId=`: the assignments the actor manages (for a coach: their groups' and the individual ones they created or whose athlete they coach, DEV-184); every assignment for management (M5-D20) |
| `GET /athletes/:id/week` | Assignments reaching the athlete in `?week=`, with the training content and the athlete's feedback |

**Feedback** (`trainings` module):

| Method + path | Does |
| --- | --- |
| `PUT /assignments/:id/feedback/:athleteId` | Create or replace the athlete's answer and results (M5-D7, M5-D13) |
| `GET /assignments/:id/feedback` | All answers to the assignment (M5-D14) |
| `GET /assignments/:id/feedback/:athleteId/comments` | The thread (M5-D12): `{ canPost, comments }`, each comment with `editedAt`, `deletedAt` (then `body` null), `canEdit`, `canDelete` |
| `POST /assignments/:id/feedback/:athleteId/comments` | `{ body }` → 201; 403 `comment_read_only` for a guardian while the athlete can log in |
| `PATCH /assignments/:id/feedback/:athleteId/comments/:commentId` | `{ body }` → 200 (M5-D23); 403 `comment_not_author`, `comment_read_only`; 409 `comment_locked`, `comment_deleted` |
| `DELETE /assignments/:id/feedback/:athleteId/comments/:commentId` | → 204, soft delete (M5-D23); same refusals |
| `POST /assignments/:id/seen` | Marks the training and its comments as seen by the actor (M5-D22) |

**Auth** (extended): `GET /auth/me` adds `derived.coachedAthleteIds` (count only in the response;
the panel never needs the list) and the coach's `coachId`.

## 6. Schema (DBML v0.7, one migration)

New tables as in the DBML: `coaches`, `groups`, `group_members`, `group_coaches`, `trainings`,
`training_blocks`, `training_items`, `training_assignments`, `training_assignment_exclusions`,
`training_feedbacks`, `training_item_results`; enums `group_coach_role`, `training_mode`,
`block_kind`, `mood` (`measurement` and `better_direction` already exist since M4's disciplines).

Changes from v0.6: `training_items.result_measurement` with its CHECK (M5-D7: set exactly when
`records_result` is true, and one of `time`, `distance`, `height`, never `points`); `file_kind` += `training_pdf` (M5-D15); new `training_feedback_comments` (M5-D12) and the
"seen" markers (M5-D22); CHECKs: assignment has exactly one of
group and athlete, `end_time > start_time`, `rpe` 1–10, `left_at > joined_at`, `pain_location` only
when `has_pain`; positions unique per training and per block; indexes for "assignments by date",
"open memberships by athlete" and "feedback by assignment". No foreign key cascades. Backfill
`coaches` for current coach users (M5-D4).

## 7. Tasks, order and interfaces

Each task is one Linear issue, one branch (the issue ID), one PR into `dev`. Issue IDs in §9.

### Phase A — foundations

**M5-1 · Schema.** §6 in one migration, DBML v0.7. Schema-only PR, merged first. No other M5 task
changes the schema. Produces: table exports in `apps/api/src/db/schema/`.

**M5-2 · Shared rules.** `parseMark`, `formatMark` (M5-D7), `isoWeekRange(week)` and `currentIsoWeek`
in Rio Verde (M5-D20), `isMemberOn(membership, date)` (M5-D9), Zod schemas for training content
and feedback, pt-BR labels for the new enums and audit actions. Parallel with M5-1. Produces: those
exports from `@escolinha/shared`.

**M5-3 · Permissions and coach scope.** §4.1 policies (`groups`, `trainings`, `assignments`,
`feedback`, the coach rules on `athletes`, `athleteHealth`, `guardians`), `coachedAthleteIds`
loaded per request (M5-D1), `/auth/me` additions, coach row on role grant (M5-D4). Updates the
`permissions-rbac` skill. Produces: the action names in §4.1; `actor.derived.coachedAthleteIds`.

### Phase B — groups

**M5-4 · Groups API.** §5 Coaches and groups, roster history, suggestions, audit. Produces:
`groups` module routes in the client.

**M5-5 · Coach access to athletes API.** `GET /athletes/picker`; coach projections on the athletes
list, profile, health and guardians reads (M5-D1); denied tests for socioeconomic, documents,
history and every non-coached athlete. Produces: picker route; coach-safe profile schema.

**M5-6 · Panel groups.** `/grupos`, `/grupos/:id` with roster (add through the picker, leave,
history), coaches, suggestions; coach mode of `/atletas` and the profile (read-only tabs).

### Phase C — trainings

**M5-7 · Trainings API.** Library, create, content replace with the lock (M5-D6), PDF upload and
download (M5-D15), duplicate, delete, audit. Produces: `trainings` module routes.

**M5-8 · Assignments API.** Assignments, the reach function (M5-D9), exclusions, customize
(M5-D10), coach week and athlete week. Produces: assignment and week routes;
`athletesReachedBy(tx, assignmentId)` exported for M6.

**M5-9 · Panel trainings.** `/treinos` library, editor (blocks and items, `records_result` with
measurement), PDF mode, duplicate, delete, "Duplicar para editar" when locked.

**M5-10 · Panel assignments and coach week.** Assign dialog (group or athlete, date, times,
location, "Atribuir de novo"), `/semana`, `/atribuicoes/:id` with reached athletes, exclusions and
customize.

### Phase D — feedback

**M5-11 · Feedback API.** Submit and replace with results (M5-D7, D13), read per assignment
(M5-D14), comment threads (M5-D12), seen markers (M5-D22). Comment edit and delete with audit history and
the guardian posting rule: DEV-172 (M5-D23).

**M5-12 · Panel athlete week and feedback.** "Minha área" → Treinos (week navigator, cards, the
training, the form with per-repetition results); answers on `/atribuicoes/:id` for coaches; the comment
thread under each answer; the "novo" badges.

### Phase E — proof and rollout

**M5-13 · E2E.** Coach creates a group, adds an athlete through the picker, writes a training with
a recorded item, assigns it to the group for today; the athlete sees it in their week, answers with
two repetitions; the coach reads the answer; a coach of another group gets 404 on that athlete; an
excluded athlete does not see the training.

**M5-14 · Staging (Mateus).** Promote, create a coach user, run the flow on a real phone.

### Dependency map

| Task | Blocked by |
| --- | --- |
| M5-1, M5-2 | — (spec merged) |
| M5-3 | M5-1 |
| M5-4 | M5-2, M5-3 |
| M5-5 | M5-3 |
| M5-6 | M5-4, M5-5 |
| M5-7 | M5-2, M5-3 |
| M5-8 | M5-4, M5-7 |
| M5-9 | M5-7 |
| M5-10 | M5-6, M5-8, M5-9 |
| M5-11 | M5-8 |
| M5-12 | M5-10, M5-11 |
| M5-13 | M5-12 |
| M5-14 | M5-13 and the milestone review fixes |

## 8. Execution and agents

As in M4 (§8 there), with the M4 lessons:

- **Subagents.** Backend issues: `backend-implementer`; frontend issues: `frontend-implementer`;
  M5-13 in the orchestrator's session or a general subagent; M5-14 is Mateus's.
- **Model per issue:** the issue's "Recommended model" (Opus for M5-3, 5, 7, 8, 11; Sonnet for the
  rest; Haiku for M5-14).
- **Lanes.** At most one backend and one frontend subagent at a time, on disjoint files. Backend
  order: M5-1 ‖ M5-2 → M5-3 → M5-4 → M5-5 → M5-7 → M5-8 → M5-11. Frontend: M5-6 (after M5-5) →
  M5-9 (after M5-7) → M5-10 (after M5-8) → M5-12 (after M5-11). Then M5-13, the milestone review,
  its fixes, and M5-14.
- **Rules for every subagent:** `task-intake` first; tests first, with the failing run pasted in
  the PR; branch = issue ID; PR into `dev`; never merge; no AI attribution; no `eslint-disable`,
  `ts-ignore`, skipped test or CI change to get green; generated client never merged by hand.
- **GitHub budget (Mateus, 2026-11-30):** no `gh pr checks --watch`, no polling, no `sleep` for CI,
  no `watch_pull_request`. After the push, one PR query, report the link and the CI state at that
  moment, and stop. Mateus watches CI and reports failures.
- **Web tests:** assertions on values that arrive after a fetch use `findBy…` or `waitFor` (the
  DEV-149 flake).
- **Security issues** (label `security`): `security-checklist` and `securitymaxxing:diff`.
- **Reviews.** Claude reviews every PR before Mateus merges: diff, local runs, mutation checks on
  the reach function, the coach scope and the feedback window, and a browser check for screens.
- **Milestone close:** a fresh `reviewer` subagent over the whole M5 range with the anti-goals in
  §2; findings become M5 issues.

## 9. Issues

This spec lands with **DEV-151**; every M5 issue waits for it. Created 2026-12-01.

| Task | Issue | Model | Labels |
| --- | --- | --- | --- |
| M5-1 | DEV-152 | Sonnet | db |
| M5-2 | DEV-153 | Sonnet | contracts |
| M5-3 | DEV-154 | Opus | api, security |
| M5-4 | DEV-155 | Sonnet | api |
| M5-5 | DEV-156 | Opus | api, security |
| M5-6 | DEV-157 | Sonnet | web |
| M5-7 | DEV-158 | Opus | api, security |
| M5-8 | DEV-159 | Opus | api, security |
| M5-9 | DEV-160 | Sonnet | web |
| M5-10 | DEV-161 | Sonnet | web |
| M5-11 | DEV-162 | Opus | api, security |
| M5-12 | DEV-163 | Sonnet | web |
| M5-13 | DEV-164 | Sonnet | web |
| M5-14 | DEV-165 | Haiku | infra, needs-human |

## 10. Definition of done

- Every route in §5 has integration tests, including 401, 403/404 and "database unchanged" denied
  cases; each new policy has matrix unit tests (§4.1); `parseMark` and the reach function have
  table tests covering the edge dates (joined on the day, left on the day, excluded, inactive).
- No anti-goal in §2 is violated (the milestone review checks each one).
- CI green; `pnpm api:check` clean; E2E M5-13 passes on mobile and desktop.
- On staging (M5-14): a coach builds a group and a training on a phone, an athlete answers it.
- System spec updated after approval: §4.5 no longer provisional on the points decided here;
  §11 open item "trainer–athlete chat" answered (comments now, chat in the refinement); DBML v0.7.

## 11. Left to the builder

Component layout within `brand-guidelines` and `web-feature-structure`; exact pt-BR copy within
`ui-language-ptbr`; the colour palette offered for groups (from the brand tokens); index names;
page sizes (default 25); how blocks and items are reordered in the editor (buttons are enough);
the week navigator's look.

## 12. Waiting for Mateus

**Approved by Mateus (2026-12-01):** M5-D1 (what a coach sees, including that a coach can make any
athlete "coached"), M5-D2 (picker), M5-D3 (coaches create groups), M5-D12 (comment thread; chat
later), M5-D13 (no deadline), M5-D6 (content locked after the first answer).

Also approved: M5-D22 (badges, no email; PWA push with the chat later) and M5-D23 (answer
locked after the coach's first comment; comments never edited, soft delete). **Changed by Mateus
(2026-12-02):** no answer lock for now (DEV-171); comments are edited and deleted under the rules of
M5-D23, with audit history, and guardians post only while the athlete has no active login (DEV-172).

**Linear changes:** M5 milestone description without "[PROVISIONAL]" and with "coach access to
athletes" (approved 2026-12-01, applied). Target date unchanged.

**Client open items M5 works around:** validation of the groups and trainings model (after M7, by
Mateus's decision).

## 13. Amendments from M7

Amended by M7 (approved 2026-12-07). The full rules are in
[`2026-12-07-m7-calendar-and-competitions-design.md`](2026-12-07-m7-calendar-and-competitions-design.md),
section 7.2. The decisions above are not rewritten; read them together with these notes:

- **§2 "Not in M5":** per-exercise progress charts and personal records are delivered per discipline (M7-D29).
- **M5-D6:** the content lock does not cover `training_items.discipline_id` (M7-D21).
- **M5-D7:** an item that records results may point to a discipline of the same measurement; its repetitions are personal marks (M7-D20).
- **M5-D14 / K:** the athlete's training marks are also read by the athlete's coaches, through records and charts (M7-D28).
- **M5-D13 / feedback:** staff still never write the answer; they review marks separately (M7-D22).
- **§4.2:** "Minha área" → Treinos is renamed Agenda (M7-D14); M5-D22 badges extend to events.

## 14. Amendments from M8

Amended by M8 (approved 2026-12-09). The full rules are in
[`2026-12-09-m8-community-and-inventory-design.md`](2026-12-09-m8-community-and-inventory-design.md),
section 7.2. The decisions above are not rewritten; read them together with these notes:

- **M5-D22:** the Mural badge uses `feed_reads` (M8-D12), not `training_views`. M5-D12 and D23 are unchanged; post comments follow M8-D10, a separate rule set.

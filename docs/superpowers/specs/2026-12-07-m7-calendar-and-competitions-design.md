# M7 — Calendar & Competitions (milestone spec)

> **Status:** approved by Mateus on 2026-12-07 · **Date:** 2026-12-07 ·
> **Window:** from Mon 12-07 (the Linear target date stays as planned)
> Mateus expects much of the events, competitions and results behaviour to change once the system
> is used; until then this is the plan.
> **Parent:** `2026-11-12-escolinha-jp-system-design.md` (§3.2 roles, §3.3 tiers, §4.4 documents,
> §4.6 attendance, §4.7 calendar and competitions, §4.10 public site, §4.11 settings, §12 D15)
> **Builds on:** M4 (catalogs, documents, files, "Minha área", `isMinorOn`), M5 (groups, coach scope
> M5-D1, trainings and feedback M5-D6/D7/D13, athlete week M5-D20, badges M5-D22), M6 (sessions,
> records, offline roll call M6-D6, frequency M6-D17, month close M6-D11, M6-D16 which this spec
> replaces)
> **Data model:** `docs/database/schema.dbml` v0.8 → v0.9 (four schema PRs, §8)
> **Seed data:** `2026-12-07-m7-cbat-catalogue.md` (disciplines, category programme, extra record
> distances, draft travel authorization term)
> **Inputs:** Mateus's answers in three rounds (the Tech Lead's decision log, not in the repo) and
> `2026-12-07-m7-cbat-research.md` (CBAt facts with sources; "research §N" below points to it)
> **Execution:** an orchestrator session runs the issues below with subagents. This spec doubles as
> the plan: §8 gives the order and the interfaces each task produces. No separate plan document.

**How attribution reads in this file.** "(Mateus, 2026-12-07)" marks only what he answered
in writing. "(accepted by Mateus)" marks the round-1 own calls A–K he approved with
"Concordo com tudo dessas decisões". "(Tech Lead call, not contested)" marks the round-2 calls sent
as "answer only if you disagree" that he did not contest. "(Tech Lead call, approved with the
spec)" marks the round-3 calls. "(author's call)" marks what this spec decides on its own;
the
approval of the spec covers them.

## 1. Goal

At the end of M7, management creates any kind of event (a CBAt competition, a meeting, a uniform
delivery, a Christmas party) as **open** (every user sees it and athletes can join) or
**exclusive** (only the convoked athletes, their guardians and staff see it). Coaches convoke groups
and athletes, families answer "Vou" / "Não vou" in the panel, guardians of minors send the signed
travel authorization, and management sees on one screen who is ready to travel. If the event is
marked "Conta na frequência", coaches take one roll call per event day, offline like a training
roll call, and it counts in the M6 frequency. After a competition, coaches, management or the
athlete record the results with the same data as a CBAt result sheet (phase, heat, position, mark,
wind, timing, status). Every athlete has **personal marks**: records per CBAt discipline built from
competition results, training repetitions and marks the athlete adds, with progress charts, a
"fastest speed" card and a highlighted set the athlete chooses. Nothing ranks athletes against
each other. Families find events in "Minha área" → **Agenda** and can subscribe to the school's
open events in Google Calendar. No email is sent for any of it.

**Why now:** competitions are the foundation's showcase and the reason minors travel; the client
required that the system follow CBAt rules (Mateus, 2026-12-07: "foi uma exigência do cliente ser
fácil de seguir a cbat e seguir as normas de prova").

**Provisional model.** Events and attendance stay `[PROVISIONAL]` until the client sees M5–M7
(Mateus's decision of 2026-11-30); changes after that feedback become M10 issues.

## 2. Scope

**In M7 (the whole system-spec scope; Mateus, 2026-12-07: "quero entregar tudo, independente do
prazo"):**

- Events of every type, open or exclusive, created, edited, cancelled and deleted by management;
  multi-day events.
- Convocation by groups and athletes (coaches and management), joining an open event (families),
  RSVP, disciplines per participation.
- Competition checklist (RSVP, competition documents valid on the event date, CBAt registration
  warnings, travel authorization) for management.
- Travel authorization for minors: template (event's own or the default from settings), signed
  upload with versions, approve or request a new upload.
- Competition results with CBAt per-phase data; derived medals.
- The CBAt discipline catalogue per category and sex, seeded and editable; extra record distances.
- Personal marks: manual entries by the family or staff, training repetitions linked to a
  discipline, competition results; personal records, "fastest speed", highlights, origin filter,
  staff exclusion or correction of a training mark, progress charts.
- Athlete CBAt data (CBAt number, inscription validity, SUS card number) and the CBAt documents
  (CPF, Cartão SUS, Termo LGPD); the club's CBAt code and acronym in settings.
- Event roll calls (one per event day) counted in the M6 frequency, offline like M6-D6.
- "Minha área" → Agenda (trainings and events), panel notices, "Adicionar ao Google Agenda"
  button, a subscribable ICS feed of open events.
- E2E of the competition flow and of the open-event roll call flow.

**Not in M7:** any email about events, convocations, authorizations or results (Mateus, 2026-12-07,
round 3: "Não vamos mandar e-mail então. Eles devem entrar na plataforma"); the event banner image
and the public events page (M9; Mateus, 2026-12-07: banner "comes with M9"); rankings or any
comparison between athletes (Mateus, 2026-12-07); importing or scraping CBAt data (no public API;
`robots.txt` forbids the data paths, research §5); push notifications (system spec §4.12); recurring
events (author's call); syncing through the Google Calendar API (author's call: the ICS feed needs no
Google credentials); homologating records against CBAt rules (these are personal marks).

**Anti-goals** (a failure even if it "works"):

- A family, or anyone not convoked, seeing that an exclusive event exists (list, detail, agenda,
  ICS feed, notices, counts), or a family seeing the names of other athletes of any event.
- A coach receiving a document, a document status, an authorization file or its status, the SUS
  card number or the CPF through any M7 route (G, accepted by Mateus).
- A minor's participation shown as "Pronto" while the authorization is missing, pending or waiting
  for a new upload.
- An authorization file, a result or a mark lost by a resubmission, an edit or a staff correction
  (versions are append-only; edits and deletions are audited with before and after; a staff
  correction never rewrites the athlete's training answer).
- A record computed in the wrong direction, from a mark whose measurement differs from the
  discipline's, or from a relay mark.
- A ranking, leaderboard, "best of the group" or any view that orders different athletes by mark.
- A cancelled event still accepting answers, joins, uploads, results or roll calls, or still counting
  in the frequency.
- A roll call of an event not marked "Conta na frequência" counting for anyone; unchecking it
  silently keeping an old roll call in the percentages.
- An M7 change breaking an offline training roll call already queued on a phone (marks queued before
  the deploy must still be sent after it).
- The ICS token in any log, or a feed that keeps working after the user is deactivated or rotates it.
- Convoking a group adding `inactive` athletes, or later roster changes changing who was convoked.

## 3. Decisions

### 3.1 Events, visibility and convocation

| # | Decision |
| --- | --- |
| M7-D1 | **Whole scope, no cuts** (Mateus, 2026-12-07). The cuts of the earlier proposal (not in the repo; event roll call, charts, emails as optional) are void; emails are out for a different reason (M7-D12). |
| M7-D2 | **Event fields** (system spec §4.7; Mateus, 2026-12-07: "Events are any kind of event"). Title (1–120), type, access (M7-D4), `starts_at` and `ends_at` (both required, `ends_at > starts_at`, at most 14 Rio Verde calendar days from the first to the last; author's call: required end makes multi-day roll calls, the ICS feed and the Google link unambiguous; the form defaults the end to start + 2 h), location (≤ 200), city (≤ 80), state (UF, the shared list), optional description (plain text ≤ 4000), `info_url` and `results_url` (https only, ≤ 500; shown as links, never fetched by the server), competition level (only for `external_competition`; values `municipal`, `regional`, `state`, `national`, `international`, `school`; Tech Lead call, not contested), organizer name (≤ 120, competitions only), the competition's categories (optional, used to suggest disciplines), "Conta na frequência" (M7-D32), "Exige autorização de viagem" (M7-D11), its template (optional PDF), "Mostrar no site" (M7-D37). Types: `external_competition`, `foundation_event`, `meeting`, `uniform_delivery`, `social` ("Confraternização", new; author's call from Mateus's examples "festas de confraternização", "eventos de Natal"), `other`. Past dates allowed (recording a past competition). Times are entered and shown in America/Sao_Paulo. |
| M7-D3 | **Who does what** (Mateus, 2026-12-07: "gestão cria o evento, treinadores adicionam atletas e fazem frequencia"). Management and admin create, edit, cancel and delete events and upload templates. Management, admin and **any** coach convoke, remove convoked athletes, set disciplines per participation, take event roll calls (Mateus, 2026-12-07, answer 2) and record results (Mateus, 2026-12-07, answer 9). Coaches see every event and its participant list (names, category, RSVP, disciplines, results), never the document or authorization columns (G, accepted by Mateus). |
| M7-D4 | **Open and exclusive** (Mateus, 2026-12-07: "um evento pode ser aberto pra todos ou exclusivo para convocados"; round 2: exclusive events are visible only to the convoked, their guardians and staff). Column `access` = `open` \| `exclusive`, default `exclusive` in the form (author's call: the safe default). **Staff** (management, admin, every coach) see every event. **An open event** is visible to every signed-in user. **An exclusive event** is visible to a family only through a participation of the athlete (self or linked); for anyone else it does not exist: 404 on every route, absent from lists, agenda, ICS, notices and counts. **Families never see other participants** (author's call: minors' names and trips are not shown to other families; the family view carries only their own participations). **Changing access** (management, any time before cancel): open → exclusive keeps every participation, `joined` ones included (they now see it as convoked athletes do); athletes without a participation lose sight of it at once. Exclusive → open lets everyone see and join. Roll calls already opened keep their frozen list; the next day's roll call uses the rule of the access at its opening (M7-D33). Audited inside `event.update`. |
| M7-D5 | **Joining an open event** (Mateus, 2026-12-07: "se for aberto todos podem ver e entrar"). The athlete (self, a minor with a login included) or a linked guardian presses "Participar": a participation with `origin = joined` and `rsvp = yes` (`rsvp_by` = the caller). Allowed while the event is open, not cancelled and not started (409 `event_started`, `event_cancelled`), for an `active` or `on_leave` athlete (409 `athlete_inactive`). Joining twice returns the existing participation (200). Staff add athletes to an open event through convocation (M7-D6). Leaving = answering "Não vou" (the row stays, author's call: it keeps the history and the RSVP rule of M7-D7). Joining is not audited (a family action, like RSVP). |
| M7-D6 | **Convocation** (system spec §4.7; B and C accepted by Mateus). `POST /events/:id/convocations` takes `{ groupIds[], athleteIds[] }` (at least one). A group resolves to its memberships open **today** (Rio Verde) when the button is pressed: a snapshot; `inactive` athletes are skipped; later roster changes never change the list. Already participating athletes are skipped (unique (event, athlete), insert … on conflict do nothing). The answer lists `added` and `skipped` with a reason (`already_participating`, `athlete_inactive`). Works on open and exclusive events, while not cancelled (409 `event_cancelled`); past events allowed (recording). A participation is removed only while it has no result and no travel authorization upload (409 `participation_has_records`); nor while it has a roll call record that was not removed (same code): the athlete is first removed from the roll call, with the reason of M6-D9 (author's call: an athlete in an event's attendance must still be able to see the event). Audited `event.convoke` (event, counts, athlete ids) and `event.participation_remove`. |
| M7-D7 | **RSVP** (Mateus, 2026-12-07, answer 6: athlete or guardian, last answer wins, also for minors; D accepted by Mateus: changes until the event starts, then staff only). Values `pending`, `yes`, `no`. The athlete (self, any age) or any linked guardian answers until `starts_at` (409 `event_started` afterwards); staff (management, admin, any coach) record an answer for the family at any time, audited `event.rsvp_on_behalf`. `rsvp_by`, `rsvp_at` keep the last writer. A family's own answer is not audited. Cancelled event: 409 `event_cancelled`. |
| M7-D8 | **Cancel and delete** (A accepted by Mateus). An event with no participation and no roll call session is deleted (204); with any session it answers 409 `event_has_attendance` and can only be cancelled. Otherwise it is cancelled with a reason (≤ 500): `cancelled_at`, `cancelled_by`, `cancel_reason`. Cancelling is final. A cancelled event stays in lists as "Cancelado"; every write on it answers 409 `event_cancelled` (edit, convoke, join, RSVP, upload, review, results, roll call); reads keep working. Its roll calls stop counting (M7-D35). Cancelling is refused while any day of the event with a taken roll call is in a closed month (409 `attendance_month_closed`, M6-D11). Audited `event.create`, `.update` (before and after), `.cancel`, `.delete`. |
| M7-D9 | **Disciplines per participation** (DBML `participation_disciplines`). Staff and any coach set the disciplines an athlete is entered in: any active discipline (409 `discipline_inactive`). The form suggests the CBAt programme of the event's categories and the athlete's sex (M7-D15) but never blocks (school meets use other specs, research §2.5). A warning, never a block, when a Sub-14 or Sub-16 athlete is entered in more than 3 individual disciplines (N12 §4º–§6º; author's call). It pre-fills the results form. |

### 3.2 Checklist, travel authorization, notices and calendar

| # | Decision |
| --- | --- |
| M7-D10 | **Competition checklist** (system spec §4.7; E and G accepted by Mateus). Only for `external_competition` events; staff (management, admin) only: coaches get the coach view without these columns. Per participation: RSVP; **competition documents** = every active document type with requirement `competition` that applies to the athlete on the event's start date (`documentTypeApplies`, minor computed with `isMinorOn` on that date), each evaluated with the folder rules on the event's start date (an approved document expiring before it reads "Vencido"); **travel authorization** (M7-D11); **CBAt warnings**, never blocking: no CBAt number, inscription validity empty or ending before the event's last day, or ending less than 72 h before the start (N01 Art. 13). **"Pronto"** = RSVP `yes` + every competition document approved and valid on that date + authorization approved or not required. Rows with RSVP `no` are listed apart and never "Pronto". |
| M7-D11 | **Travel authorization** (Mateus, 2026-12-07, answer 7: only for minors, signed "até a data"; F and G accepted by Mateus; Tech Lead call, not contested: minor = under 18 on the event date, due at the event start, warn without blocking). **Required** for a participation when the event has "Exige autorização de viagem", the athlete is a minor on the event's start date, and RSVP is not `no`. An athlete without a stored birth date counts as a minor, as in the digital folder (M4-D23; Tech Lead decision, 2026-12-08, DEV-229). **Upload:** a linked guardian or management (403 `travel_authorization_guardian_only` for the athlete and for coaches; F names the adult athlete, who is never required to send one), PDF, JPEG or PNG, 10 MB, new file kind `travel_authorization`, as a new version in `travel_authorizations` (unique per participation and version). A new version is accepted when there is none or the latest is `resubmit_requested` (409 `travel_authorization_under_review` while the latest is pending, 409 `travel_authorization_approved` after approval); not required: 409 `travel_authorization_not_required`. **Review:** management or admin approve the latest pending version or request a new upload with a note (1–500, required for the request); a new upload may also be requested on the latest **approved** version, so a wrong approval or a changed trip can be undone (author's call; nothing is deleted). Editing the dates, location, city or UF of an event that has approved authorizations shows management the warning "Este evento tem autorizações aprovadas. Confira se o termo ainda vale." (the approvals stay); 409 `travel_authorization_not_latest` / `travel_authorization_decided`. Status of the participation = the latest version's (`missing` when none): labels reuse the folder's ("Pendente", "Aprovado", "Reenvio solicitado") plus "Não enviada". **Due:** the event start; after it the checklist and the family's card show "Atrasada" but uploads and reviews still work until the event's last day ends (then staff only). Nothing is deleted. Files stream through the API (M4-D4 headers) to the athlete, linked guardians, management and admin only. Audited `travel_authorization.upload`, `.approve`, `.request_resubmission`. **Separate table**, not `athlete_documents` (author's call: the folder shows the latest version per type, and a per-event authorization there would show last trip's status and number versions across events; `athlete_documents.event_participation_id` stays unused). **Template:** the event's own PDF if uploaded, else the default from Configurações → Competições (M7-D31), else none ("Modelo não disponível"); downloadable by anyone who sees the event. The default starts empty: the draft term in the catalogue appendix must be reviewed by the client before management uploads it (Mateus, 2026-12-07, answer 12). |
| M7-D12 | **No email; panel notices** (Mateus, 2026-12-07, round 3; existing invite, reset, document resubmission and monthly attendance emails unchanged). Notices (Tech Lead call, approved with the spec): for each athlete the user acts for, **actions** = participations of non-cancelled, not-started events with RSVP `pending`, plus required authorizations `missing` or `resubmit_requested` before the event's last day ends; **"Nova convocação"** on a participation the user has not opened yet (`event_views`, per user and event, written by `POST /events/:id/seen`, like M5-D22 `training_views`); A participation counts as unseen ("Nova") only while its event is not cancelled and its last day (Rio Verde) has not ended (Tech Lead, 2026-12-08). **"Hoje"**: events of today (Rio Verde) with a participation whose RSVP is not `no`. Shown as: a badge on the "Agenda" tab (actions + unseen), a "Convocações e avisos" block at the top of the Agenda, and a "Hoje" card on Início for families. Management sees a badge on "Eventos" with the authorizations waiting for review. One route, `GET /me/event-notices`, gives all counts for the caller. |
| M7-D13 | **Google Calendar** (Mateus, 2026-12-07, answer 8: "add to Google Calendar"; round 2: ICS link for open events only, in M7). **Button** "Adicionar ao Google Agenda" on every event page the user can see (Tech Lead call, approved with the spec): a `calendar.google.com/calendar/render?action=TEMPLATE` link built in the panel from title, UTC start/end, location and the panel URL of the event (no description, no participant data); parameters per research §6(b) (community spec, unverified with Google). **ICS feed** (author's calls on protection): one secret link **per user** (any active user), created on demand in "Minha conta" → "Agenda no Google" with "Copiar link", "Gerar novo link" (the old one stops at once) and "Desativar". Token: 32 random bytes, base64url; only its SHA-256 is stored (`calendar_feed_tokens`, one row per user). URL `GET /api/calendar/feed.ics?token=…`: the token goes in the **query string** because the API request logger drops the query (`app.ts` serializer, verified on `origin/dev`). Unknown token, or a user who is not `active` or is deleted: 404. Rate limit 60 requests per minute per IP (`@fastify/rate-limit` is already a dependency). Content: open events only, from 30 days ago to 365 days ahead; an event cancelled in that window stays with `STATUS:CANCELLED` so subscribed calendars drop it; an event that turned exclusive simply disappears. Per event: `UID` = `<event id>@escolinha-jp`, `SUMMARY`, `DTSTART`/`DTEND` in UTC, `LOCATION` (location, city, UF), `URL` (panel), `STATUS`, `LAST-MODIFIED`; never the description, participants or RSVPs. Headers `Content-Type: text/calendar; charset=utf-8`, `Cache-Control: private, max-age=900`, `X-Robots-Tag: noindex`. Help text: Google adds a URL calendar only on a computer, then it shows in the phone app; Google refreshes it on its own schedule (hours; unverified). Audited `calendar_feed.create` and `calendar_feed.revoke` (no token value). |
| M7-D14 | **Agenda** (I accepted by Mateus). The "Treinos" tab of Minha área becomes **"Agenda"** (`?aba=agenda`; `?aba=treinos` keeps working as an alias). The same ISO-week navigator lists per day the trainings (M5 week, unchanged) and the events: the athlete's participations (any RSVP) and the visible open events without a participation (with "Participar"). Each event card: date and time, title, type, "Cancelado", RSVP state, authorization state when required, "Nova". It opens the family event page (details, "Vou" / "Não vou", template download, "Enviar autorização assinada" with the version history and the review note, "Adicionar ao Google Agenda", the athlete's results with "Lançar meu resultado" after the start). Data: `GET /athletes/:id/events?from=&to=` (≤ 62 days) next to the existing week route. |

### 3.3 Catalogue, results and personal marks

| # | Decision |
| --- | --- |
| M7-D15 | **The discipline catalogue follows CBAt** (Mateus, 2026-12-07, answer 11: "as provas devem ser igual da CBat", management adjusts; Tech Lead call, not contested: seeded per category and sex, management can add). One discipline per event **and spec** (implement weight, hurdle height), because marks with different specs are not comparable (research §2.5). New columns: `code` (stable seed key, unique, null for rows management adds), `kind` (`individual`, `relay`, `combined`), `distance_m` (set only for flat running events, used for speed, M7-D25; the API accepts it only on an `individual` discipline measured in `time`, else 400 `distance_not_allowed`, also when an edit changes the measurement or kind and keeps a distance), `wind_measured` (shows the wind field), `official` (true for N12 rows, false for the extra record distances). New table `category_disciplines (category_id, sex, discipline_id)`: the N12 programme, used only to suggest. `modalities.code` and `categories.code` are added and backfilled for the seeded rows by their default names, so the seed finds them even after a rename (author's call). The seed is idempotent by `code`: it inserts missing modalities, disciplines, programme rows and document types and never edits or reactivates an existing row, with one exception: a row without a code that carries a catalogue name receives the code (a discipline also receives kind, distance, wind and official, and only when it is measured the same way and in the same direction) instead of a duplicate being added. A row that already has a code is never taken over by another catalogue entry. Data: `2026-12-07-m7-cbat-catalogue.md`. Iniciação has no programme (N12 Art. 2º). Management adds, renames and deactivates disciplines in Configurações → Provas (existing screen, new fields). Once a discipline has results, personal marks or training item links, changing its measurement, direction, kind or distance answers 409 `discipline_in_use` (author's call: stored values would be ranked or read wrongly); renaming and deactivating stay allowed. |
| M7-D16 | **Marks** (system spec §4.7, M5-D7). `parseMark` additionally accepts, for time: `m:ss` (`17:45`), `h:mm:ss[,cc]` (`1:02:35`), and the CBAt sheet form with dots `m.ss.cc` (`2.21.43`, two dots only); for `points`: a whole number 1–99999 (value = points). `formatMark` prints hours (`1:02:35`) and points (`5.432 pts`). Wind: `parseWind` accepts `+1,8`, `-0.4`, `0` (−9,9 to +9,9, one decimal; stored as m/s), `formatWind` prints `+1,8 m/s`. Training items keep refusing `points` (M5-D7 unchanged). |
| M7-D17 | **Competition results with CBAt data** (Mateus, 2026-12-07, answer 10: "gostaria de ter os mesmos dados da cbat"; Tech Lead call, not contested: CBAt-style result data per phase). One row per participation × discipline × **phase**: phase (`heat` Eliminatória, `qualification` Qualificação, `semifinal`, `semifinal_by_time`, `final`, `final_by_time`, `single` Prova única), heat number, lane, bib, category competed in (default: the athlete's category in the event's year; an athlete may compete in another, research §1), position (1–999; ties allowed), status (`ok`, `dns` Não iniciou, `dnf` Não terminou, `dq` Desclassificado with the rule number, `nm` Sem marca válida), mark (as typed + normalized), timing (`electronic` Eletrônica, `manual` Manual), wind (when the discipline measures it; optional), qualification (`by_place` Q, `by_time` q, `by_referee` qR, `by_jury` qJ, `by_draw` qD), points (combined events), field attempts (optional, up to 6: mark or foul or pass, wind per attempt; vertical jumps: height and the `O`/`X`/`–` sequence), notes (≤ 500). Status `ok` needs a mark or a position; any other status has no mark. Unique (participation, discipline, phase): 409 `result_exists`. **Medal** is derived (position 1–3, status `ok`, phase `final`, `final_by_time` or `single`) instead of a stored column (author's call; replaces DBML `medal`). **Relays:** each runner's participation gets the team's row (same mark and position). **Combined events:** the total points on the combined discipline; sub-event marks optional with phase `single`. Results open from the event's start day (409 `event_not_started`), never on a cancelled event. **Result date** (Mateus, 2026-12-09, DEV-255): each result has its own optional date, one of the event's Rio Verde days (400 `result_date_out_of_event` otherwise); unset, it is the event's first day, so one-day events and older rows behave as before. Responses always carry the effective `resultDate`, and records, charts and mark lists use it (M7-D23). |
| M7-D18 | **Who records results** (Mateus, 2026-12-07, answer 9: management, any coach, and the athlete in their profile; Tech Lead call, not contested: the athlete edits only own entries, any coach and management edit or delete any mark; Mateus, 2026-12-07, round 2: "o treinador e a gestão podem editar"). Staff (management, admin, any coach) create, edit and delete any result of any event. The family (athlete or linked guardian) creates results on the athlete's own participation and edits or deletes only rows entered by the family (`entered_as = family`; 403 `result_staff_entered` on a staff row). Family-entered results count at once (Mateus, 2026-12-07, round 2: "opção B"). Every create, update and delete is audited (`competition_result.*`, before and after). |
| M7-D19 | **Manual personal marks** (Mateus, 2026-12-07, round 2 answer 4 and round 3 answers 2–3; Tech Lead call, not contested: the athlete or guardian can add a result of a competition not registered in the system). Table `personal_marks`: discipline, date (not in the future), context `training` or `competition`, mark, timing, optional wind, and for `competition` the competition name (required), level, city, UF and position. Used for PDF trainings (no steps to record, Mateus round 3) and for competitions outside the system. The family creates them and edits or deletes their own (`entered_as = family`); staff (management, admin, coaches of the athlete) create, edit and delete any. Audited `personal_mark.create`, `.update`, `.delete` with before and after. |
| M7-D20 | **Training repetitions are marks** (Mateus, 2026-12-07, round 3: "Nos demais quer o treinador monta o atleta pode marcar o que ele fez por etapa do treino, isso podem ser recordes"; mechanism: Tech Lead call, approved with the spec). A prescribed training item that records results may point to one discipline (`training_items.discipline_id`, optional). Every recorded repetition (`training_item_results` with a value) of such an item becomes a personal mark of the athlete, dated on the assignment's date, origin training, timing `manual` (author's call: training times are hand-timed). Nothing is copied: marks are read through the join, so a later answer change or link change shows at once. Items without a discipline never feed records (their repetitions stay in the M5 answer only). PDF trainings use M7-D19. |
| M7-D21 | **Which disciplines an item may point to; the suggestion** (author's calls). Allowed: an active discipline whose `kind` is `individual` and whose `measurement` equals the item's `result_measurement` (time, distance or height; never points, relays or combined): 400 `discipline_not_linkable`, `discipline_measurement_mismatch`. The link is set in the training editor while the content is editable, and also after the content lock of M5-D6 through `PUT /trainings/:id/items/:itemId/discipline` (it changes no prescribed content and no answer; same editors as the training: owner, management, admin; audited `training_item.discipline_link` with before and after). **Suggestion:** a pure function `suggestDisciplines(item, disciplines)` in `@escolinha/shared` reads `distance` and then `exercise`: a number with `m`, `metros`, `km` or a thousands dot (`100m`, `100 m`, `1.000`, `1km`, `1,5 km`; a leading `6x` is ignored as repetitions) becomes metres and matches flat running disciplines with that `distance_m`; words `barreira`/`barreiras` with a distance match hurdle disciplines of that distance (all heights listed, none pre-selected); `distância`, `triplo`, `altura`, `vara`, `peso`, `disco`, `dardo`, `martelo` match the field disciplines of the item's measurement. One exact candidate is pre-selected and shown as "Sugestão: 100 m — confirmar?"; several are listed; none leaves the field empty. The coach always confirms or changes; nothing is linked silently. |
| M7-D22 | **Staff remove or correct a training mark without rewriting the answer** (Mateus, 2026-12-07, round 2: "caso a gestão queira excluir depois", "o treinador e a gestão podem editar"; mechanism: author's call). The M5 answer is written only by the family (staff get 403 `feedback_family_only`), and replacing an answer deletes and re-inserts its result rows (`feedback.repository.ts`, verified), so result ids are not stable. Staff therefore write a **review** keyed by the natural key (`feedback_id`, `item_id`, `set_number`): action `exclude` ("Não contar nos recordes") or `correct` (a corrected mark), a reason (1–300), and `original_value` = the value they saw. The review applies only while the repetition's current value equals `original_value`; if the family changes that repetition, the review lapses, the new value counts and the staff screen shows "Marca alterada pelo atleta depois da revisão". The request carries `expectedValue` and answers 409 `training_mark_changed` when it differs. The training answer, the coach's answers screen and the athlete's form always show what the athlete typed; records, marks lists and charts show the corrected value labelled "Corrigida pela equipe" (excluded ones are listed greyed as "Não conta nos recordes" to staff and family). Who: management, admin and coaches of the athlete (the readers of M7-D28). Undo by deleting the review. Audited `training_mark.review` and `training_mark.review_remove` with before and after. The family corrects their own repetitions by editing the answer (M5-D23). |
| M7-D23 | **How records combine** (Mateus, 2026-12-07, round 2: records and statistics come from trainings and competitions; system spec §4.7 and D15 replaced, §7.1). Candidate marks of an athlete in a discipline: (1) competition results with status `ok` and a mark, on non-cancelled events, discipline `kind` not `relay`; (2) manual personal marks; (3) training repetitions of items linked to the discipline, with a value, after reviews (excluded ones out, corrected ones with the corrected value). **Record** = the best value by the discipline's direction; ties keep the earliest date, then a competition before a training mark. Origins: `competition` = (1) and manual marks with context `competition`; `training` = (3) and manual marks with context `training`. Filter `origin=all` (default) or `competition` ("Só competições"; Tech Lead call, not contested). Each record shows the mark, date, origin label ("Competição: <evento>", "Treino: <treino>", "Informada pelo atleta"), "Manual" when hand-timed, the wind when known. Computed by a repository query (no database view; author's call: same result, no migration churn). Relay marks are listed in the athlete's results but never feed records (author's call: they are team marks). |
| M7-D24 | **Manual timing and wind** (Mateus, 2026-12-07, round 2 answer 6: hand times count as records; round 3 answer 1: "Não precisa de aviso, as vezes so mostrar que foi marcação manual"). Every mark counts whatever its timing and wind. A hand-timed mark shows the label "Manual"; the wind, when recorded, is shown as data with no warning. (Round 3 overrides the round-2 wind warning.) |
| M7-D25 | **"Velocidade mais rápida"** (Mateus, 2026-12-07, round 3, named as a predefined record; definition: Tech Lead call, approved with the spec). The best **average** speed over the athlete's time marks in disciplines with `distance_m` (flat runs, official and extra), after reviews and with the same origin filter: `distance_m / seconds × 3.6`, shown with one decimal ("27,5 km/h") and the mark it came from ("100 m em 13"10"). Not a GPS peak. Hurdles, steeplechase, walks and relays have no `distance_m` and never count. |
| M7-D26 | **Predefined records and highlights** (Mateus, 2026-12-07, round 3: "Recordes devem ser ja predefinidos, como velocidade mais rápida, 1km mais rápido, 3km…, 5km…, melhor tempo nos 100m, … 400m etc"; round 3 answer 2: the athlete picks the highlighted disciplines; default set and list: Tech Lead call, approved with the spec). Records exist only per catalogue discipline (nothing free text): the official N12 disciplines plus the extra record distances of the catalogue. "1 km", "3 km", "5 km" are the 1.000 m, 3.000 m and 5.000 m disciplines (one discipline per distance whether on the track or the road; author's call). The profile shows the **Velocidade mais rápida** card, then the highlighted disciplines (up to 8, ordered), then every discipline with at least one mark. Default highlights while the athlete chose none: 100 m, 400 m, 1.000 m, 3.000 m, 5.000 m. The athlete or a linked guardian picks them (management too); not audited. |
| M7-D27 | **No ranking** (Mateus, 2026-12-07, round 3: "não quero os resultados mostrando em um ranking, seriam marcas pessoais"). No route returns marks of several athletes ordered by mark; the event results screen lists by athlete name and phase, with each athlete's position as the official result says. A family sees only its own athletes. |
| M7-D28 | **Who reads results, marks, records and charts** (H and K accepted by Mateus). The athlete, linked guardians, management and admin; coaches of the athlete (M5-D1) on the profile; any coach on the event screen (that event's results only). Consequence to accept (author's call): a coach of the athlete sees training marks from assignments another coach manages, through the records, because H grants the records and they now include training marks. |
| M7-D29 | **Progress charts** (Mateus, 2026-12-07: whole scope includes "training progress charts"; K accepted). Per discipline, one point per day with the athlete's best mark that day, over the chosen origin, for the last 12 months by default; competition points drawn differently from training points; the record marked. Built from the linked training repetitions, manual marks and results (M7-D23), so "per exercise" in the system spec becomes "per discipline"; unlinked items are not charted (§7.1). The chart is a small hand-made SVG or a library already in the panel (left to the builder, no heavy dependency); every chart has a table alternative for screen readers. |

### 3.4 CBAt data and settings

| # | Decision |
| --- | --- |
| M7-D30 | **Athlete CBAt data** (Mateus, 2026-12-07: "no perfil do aluno/atleta gostaria de salvar dados que ele mesmo pode preencher na cbat"; round 2 answer 5: CBAt number, inscription validity, SUS card number, CPF, SUS card and LGPD term documents). New athlete columns: `cbat_number` (digits, ≤ 12, unique when set), `cbat_inscription_valid_until` (date), `sus_card_number` (15 digits, CHECK). Edited by the athlete, linked guardians, management and admin (same editors as the profile's personal data in M4). Read: CBAt number and validity by everyone who reads the profile, coaches included (useful at a meet); the **SUS card number** follows the CPF's rule: athlete, guardians, management, admin, never coaches (author's call). Audited `athlete.cbat_update` (SUS number as a redacted field). Document types seeded by code with requirement `competition`, no validity, all ages: `cpf_copy` "CPF do atleta", `sus_card` "Cartão SUS", `cbat_lgpd_term` "Termo LGPD da CBAt" (N01 Art. 6º; the 3x4 photo and identity already exist). Management may change them to optional. No SGE login or password is ever stored. |
| M7-D31 | **Club settings** (Mateus, 2026-12-07, round 2 answer 7: the school is a CBAt club named Escolinha JP, code and acronym unknown). Configurações → **Competições** (management, admin): CBAt club code (≤ 20), acronym (≤ 15, N14), the default travel authorization template (PDF). Empty by default. Audited `settings.update`. |

### 3.5 Event roll calls and attendance

| # | Decision |
| --- | --- |
| M7-D32 | **"Conta na frequência"** (Mateus, 2026-12-07, round 1 answer 1: the event counts; round 2 answer 1: per-event checkbox, always unchecked by default, changeable "até a data do evento"; Tech Lead call, not contested: without it no event roll call; unchecked after a roll call, that roll call stops counting). Column `counts_for_attendance`, default false; creation may set it, a past event included (author's call). Management changes it until the end of the event's last day in Rio Verde (author's reading of "até a data do evento", inclusive; 409 `event_attendance_locked` afterwards) and only while every event day with a taken roll call is in an open or reopened month (409 `attendance_month_closed`). Checked: staff can open roll calls. Unchecked: opening and marking answer 409 `event_attendance_disabled`; existing event sessions stay stored but count for nobody (M7-D35); re-checking makes them count again. Audited in `event.update`. |
| M7-D33 | **The event session** (M6-D16 replaced; Mateus, 2026-12-07: one roll call per day, management and any coach). `attendance_sessions` gets `event_id`; `assignment_id` becomes nullable; CHECK exactly one source; unique (`event_id`, `date`). `date` must be one of the event's Rio Verde days (400 `date_outside_event`); it opens from that day on (409 `attendance_not_open_yet`), while the month is open (M6-D11), on a non-cancelled event with the checkbox on. Opening twice returns the existing session (insert … on conflict do nothing, then read; the event row locked `FOR NO KEY UPDATE`). **Frozen list** (Tech Lead call, not contested): open event → participations with RSVP `yes`; exclusive event → participations with RSVP not `no`; the access at the moment of opening decides. Then M6-D5's adjustments: `inactive` athletes left out, `on_leave` enter as `excused` "Afastado" (with the DEV-212 amendment). Marks, "Marcar todos presentes", add and remove athletes, last-write-wins, audit, month gate and reopenings work exactly as M6-D7 to D12 on the same routes. Managers of an event session: management, admin, any coach (the `managesSession` rule gains an event branch). Adding an athlete in the roll call of an **exclusive** event who has no participation also creates one (`origin = convoked`, `rsvp = yes`, audited `event.convoke`), in the same transaction (author's call: nobody sees the title of an exclusive event in their attendance without being able to see the event). On an open event it creates none (M6-D9 unchanged). |
| M7-D34 | **Event roll call offline** (J accepted by Mateus). Route `/chamada/evento/:eventId/:date`, in the same route block as `/chamada/:assignmentId` (cached user for this route only, M6-D6). Compatibility with phones that already hold queued marks (author's call): **no IndexedDB version change** (`DB_VERSION` stays 1, no store or index is added). Stored roll calls gain an optional `source` (`{ kind: 'event', eventId, date }`); a stored roll call or a queued mark without `source` is a training one, read as before through its `assignmentId`. `assignmentId` becomes optional in the TypeScript types only. Sync already groups marks by `sessionId` (`sync.ts`, verified), so it sends both kinds unchanged. Event roll calls are found by scanning the user's roll calls by primary key range (`[userId]` prefix), not through the `byAssignment` index (an object without `assignmentId` is not indexed). The stored roll calls list (DEV-204), the pending banner and the "answered" listener link and invalidate by source. A whole-batch 409 `event_attendance_disabled` or `event_cancelled` moves the marks to "não enviadas" with a pt-BR reason, as a closed month does. A test opens a database written by the M6 code with queued training marks, runs the M7 code, and sees them sent and acknowledged. |
| M7-D35 | **Frequency with event sessions** (M6-D17 extended). An event session counts under M6-D17 only while its event has `counts_for_attendance` and is not cancelled; otherwise it counts for nobody and leaves the athlete's month, the report, the CSV and the monthly email (the roll call screen still shows its marks). The athlete's month and the report label the session with the event's title and type instead of a training and group. Justifications cover event days as any session (M6-D15, unchanged). Repository joins on assignments and trainings become left joins with the event join. |
| M7-D36 | **Event edits after a roll call** (like M6-D24). Changing the dates so a day with a session falls outside the event answers 409 `event_has_attendance`; an event with any session is never deleted (M7-D8). |

### 3.6 Other

| # | Decision |
| --- | --- |
| M7-D37 | **Public site flag** (system spec §4.10). `show_on_website` only on open events (CHECK; 400 `website_requires_open_event`; switching to exclusive clears it). Nothing reads it in M7; M9's public events route does. |
| M7-D38 | **Audit labels.** Every new action of this spec gets a pt-BR label in `packages/shared/src/audit/labels.ts`. Not audited: a family's RSVP and join, seen markers, highlights. |

## 4. Users, screens and permissions

### 4.1 Permission matrix (policies in `packages/shared/src/permissions/policies/`)

"Staff" = management and admin. "Any coach" = a user with the `coach` role. "Coach of the athlete"
= M5-D1. "Family" = the athlete (self) and linked guardians. Admin holds every action.

| Action | Management / admin | Coach | Athlete / guardian |
| --- | --- | --- | --- |
| `events.list`, `events.read` | every event | every event | open events; exclusive only through a participation of self / linked athlete (M7-D4) |
| `events.manage` (create, edit, cancel, delete, template upload) | yes | no | no |
| `events.readTemplate` | yes | yes | if they read the event |
| `eventParticipations.convoke`, `.remove`, `.setDisciplines` | yes | any coach | no |
| `eventParticipations.join` | — | — | open event, own / linked athlete (M7-D5) |
| `eventParticipations.readList` (names, category, RSVP, disciplines) | yes | any coach | no (own participations only) |
| `eventParticipations.readChecklist` (documents, CBAt warnings, authorization) | yes | **never** | no |
| `eventParticipations.rsvp` | on behalf, any time | on behalf, any time | own / linked, until the start (M7-D7) |
| `travelAuthorizations.upload` | yes | **never** | linked guardian only (M7-D11) |
| `travelAuthorizations.read` (file, versions, status) | yes | **never** | own / linked |
| `travelAuthorizations.review` | yes | no | no |
| `competitionResults.record` | any result | any result | own participation, own family-entered rows (M7-D18) |
| `competitionResults.readEvent` | yes | any coach | own participations |
| `personalMarks.create`, `.update`, `.delete` | any | coach of the athlete, any mark | own / linked, family-entered rows only (M7-D19) |
| `trainingMarks.review` | yes | coach of the athlete | no |
| `trainings.linkDiscipline` | yes | owner of the training | no |
| `athleteMarks.read` (records, marks, speed, charts) | yes | coach of the athlete | own / linked |
| `athleteMarks.setHighlights` | yes | no | own / linked |
| `athleteCbat.read` | yes | coach of the athlete, without SUS number | own / linked |
| `athleteCbat.update` | yes | no | own / linked |
| `athleteEvents.read` (agenda) | yes | coach of the athlete | own / linked |
| `attendance.open` on an event day, `.mark`, `.manageAthletes`, `.read` on an event session | yes | any coach | no |
| `calendarFeed.manage` (own link) | yes | yes | yes |
| `settings.readCompetitions`, `.updateCompetitions` | yes | no | no |

Outsiders get 404 on an event, participation, authorization, result, mark or athlete they cannot
reach; 403 only where the resource is visible (a coach trying to edit an event, a family editing a
staff-entered result, an athlete uploading an authorization). Every denied case has a test with
"database unchanged". Rules take loaded refs: `EventRef { eventId, access, cancelled,
participantAthleteIds }` (the athletes the actor acts for that have a participation),
`ParticipationRef extends AthleteRef { participationId, eventId, access }`,
`ResultRef extends ParticipationRef { enteredAs }`, `PersonalMarkRef extends AthleteRef {
enteredAs }`, `AttendanceSessionRef` becomes a union with `{ kind: 'event', eventId }`. The API
returns `canAnswer`, `canJoin`, `canUpload`, `canEdit` flags wherever a coach-of-athlete or family
rule decides (the panel never holds `coachedAthleteIds`, M5-D8).

### 4.2 Screens (pt-BR, 360 px first, 44 px targets, cards on mobile and tables from `sm`)

- **`/eventos`** (staff and coaches; nav "Eventos", icon `Trophy`; in "Mais" for coaches; badge of
  authorizations to review for management): month navigator, filters by type and "Só competições",
  cards (date range, title, type badge, "Aberto" / "Exclusivo", "Cancelado", participants count, for
  management "N autorizações para analisar", the travel authorizations waiting for review, not a count
  of every checklist pendency; Tech Lead decision, 2026-12-08, DEV-236). "Novo evento" for management.
- **`/eventos/novo`** and the edit screen (management): the M7-D2 fields in sections ("Sobre o
  evento", "Competição" shown only for `external_competition`, "Participação": Aberto / Exclusivo,
  "Conta na frequência" with help "Só pode ser alterado até o último dia do evento", "Exige
  autorização de viagem" with template upload, "Mostrar no site" disabled unless Aberto).
- **`/eventos/:id`**, tabs:
  - **Detalhes**: data, links, template, "Adicionar ao Google Agenda", "Cancelar evento" (reason) or
    "Excluir" (no participants).
  - **Participantes**: "Convocar" (groups with member counts; athletes with the M5 picker),
    per athlete one card: name, category, RSVP (staff and coaches can set it), disciplines (edit),
    "Remover"; for management also the checklist columns (Documentos, CBAt, Autorização, "Pronto")
    and "Ver autorização" (versions, file, "Aprovar", "Pedir novo envio" with note); a filter "Só
    pendências". Coaches see no checklist column.
  - **Chamada** (when "Conta na frequência" is on): one row per event day with "Fazer chamada" /
    "Chamada: 12 de 15 marcados", opening `/chamada/evento/:eventId/:date`.
  - **Resultados** (from the start day): per discipline and phase, one row per athlete: status,
    mark (keyboard by measurement; the `invalid_mark` message), position, heat, lane, bib, wind if
    measured, timing, qualification, "Tentativas" (field events, optional), category; derived
    medal shown. Listed by athlete name, never by mark (M7-D27).
- **`/chamada/evento/:eventId/:date`**: the M6 roll call screen with the event header (title, day
  "Dia 2 de 3", location).
- **Minha área → Agenda** (was Treinos): "Convocações e avisos" block (actions, "Nova", "Hoje"),
  week navigator with trainings and events, open events with "Participar"; the family event page
  of M7-D14. Badge on the tab (actions + unseen).
- **Início** (families): "Hoje" card for today's events.
- **Profile → "Marcas"** tab (athlete, guardians, staff, coaches of the athlete; also in Minha área):
  "Velocidade mais rápida" card, highlighted records ("Escolher destaques"), "Só competições" switch,
  every record; per discipline the history (marks with origin, "Manual", wind, "Corrigida pela
  equipe", "Não conta nos recordes") and the chart; "Adicionar marca" (training or competition
  outside the system); staff actions "Não contar nos recordes", "Corrigir marca", "Desfazer".
- **Profile → Dados → "CBAt"** section: Nº de registro CBAt, Inscrição válida até, Cartão SUS (hidden
  for coaches).
- **Training editor** (`/treinos/:id`): for an item that records results, "Prova (para recordes)"
  with the suggestion of M7-D21; stays editable after the content lock.
- **Minha conta → "Agenda no Google"**: copy, new link, disable, with the help text of M7-D13.
- **Configurações → Competições** (M7-D31); **Configurações → Provas**: code (read only), kind,
  distance, wind, official badge, and a read-only "Programa CBAt" view per category and sex.

## 5. API surface

All under `/api`, the shared error shape, every status declared with Zod, 401 without a session
(except the ICS feed). The client is regenerated (`pnpm api:spec && pnpm api:client`).

**Events** (`events` module)

| Route | Purpose |
| --- | --- |
| `GET /events?month=YYYY-MM&type=` | Visible events of the month (M7-D4); staff rows add counts → 200 |
| `POST /events` | Create → 201; 400 `event_too_long`, `website_requires_open_event`, `level_only_for_competitions`; 403 |
| `GET /events/:id` | Detail, `view: full \| coach \| family` (family: own participations only) → 200; 404 |
| `PATCH /events/:id` | Edit → 200; 409 `event_cancelled`, `event_has_attendance`, `event_attendance_locked`, `attendance_month_closed`; 400 as create |
| `POST /events/:id/cancel` | `{ reason }` → 200; 409 `event_cancelled`, `attendance_month_closed` |
| `DELETE /events/:id` | 204; 409 `event_has_participants`, `event_has_attendance` |
| `PUT /events/:id/template`, `GET /events/:id/template` | Upload (PDF, 10 MB) → 200 / stream the event's or the default template; 404 `template_missing` |
| `POST /events/:id/seen` | Marks the event seen by the caller → 204 |
| `POST /events/:id/convocations` | `{ groupIds, athleteIds }` → 200 `{ added, skipped }`; 409 `event_cancelled` |
| `POST /events/:id/join` | `{ athleteId }` → 201 new / 200 existing; 409 `event_started`, `event_cancelled`, `athlete_inactive`; 404 exclusive |
| `GET /events/:id/participations` | Staff: checklist view; coaches: list view (discriminated `view`) |
| `DELETE /events/:id/participations/:participationId` | 204; 409 `participation_has_records` |
| `PUT /participations/:id/disciplines` | `{ disciplineIds }` → 200 `{ warnings }`; 409 `discipline_inactive` |
| `PUT /participations/:id/rsvp` | `{ rsvp: 'yes' \| 'no' }` → 200; 409 `event_started`, `event_cancelled` |
| `POST /participations/:id/travel-authorizations` | Multipart → 201; 403 `travel_authorization_guardian_only`; 409 `travel_authorization_not_required`, `_under_review`, `_approved`, `event_cancelled` |
| `GET /participations/:id/travel-authorizations` | Versions with status, note, reviewer |
| `GET /travel-authorizations/:id/file` | Streamed download (M4-D4 headers) |
| `POST /travel-authorizations/:id/review` | `{ decision: 'approved' \| 'resubmit_requested', note? }` → 200; 409 `travel_authorization_not_latest`, `_decided` |
| `GET /travel-authorizations?status=pending` | Management queue |
| `GET /events/:id/results` | Results of the event (staff, any coach; family: own) |
| `POST /participations/:id/results` | Create → 201; 400 `invalid_mark`, `result_status_conflict`, `invalid_wind`; 409 `result_exists`, `event_not_started`, `event_cancelled`, `discipline_inactive` |
| `PATCH /competition-results/:id`, `DELETE /competition-results/:id` | 200 / 204; 403 `result_staff_entered` |
| `GET /athletes/:id/events?from=&to=` | Agenda events (≤ 62 days; 400 `range_too_long`) |
| `GET /me/event-notices` | Per athlete acted for: actions, unseen, today; for management `authorizationsToReview` |

**Marks** (`marks` module, new)

| Route | Purpose |
| --- | --- |
| `GET /athletes/:id/records?origin=all\|competition` | `{ speed, highlights, records }` (M7-D23, D25, D26) |
| `GET /athletes/:id/marks?disciplineId=&origin=&from=&to=` | Marks with origin, review state, for the history and the chart |
| `PUT /athletes/:id/record-highlights` | `{ disciplineIds }` (≤ 8, distinct, active) → 200 |
| `POST /athletes/:id/personal-marks` | → 201; 400 `invalid_mark`, `date_in_future`, `competition_name_required` |
| `PATCH /personal-marks/:id`, `DELETE /personal-marks/:id` | 200 / 204; 403 `mark_staff_entered` |
| `PUT /feedback/:feedbackId/items/:itemId/sets/:setNumber/review` | `{ action, mark?, reason, expectedValue }` → 200; 409 `training_mark_changed`; 404 |
| `DELETE /feedback/:feedbackId/items/:itemId/sets/:setNumber/review` | 204 |
| `PUT /trainings/:id/items/:itemId/discipline` | `{ disciplineId \| null }` → 200; 400 `discipline_not_linkable`, `discipline_measurement_mismatch`; 409 `discipline_inactive` |

**Athletes, settings, catalogs, calendar**

| Route | Purpose |
| --- | --- |
| `GET /athletes/:id/cbat`, `PATCH /athletes/:id/cbat` | M7-D30 (coach view without `susCardNumber`); 409 `cbat_number_taken`; 400 `invalid_sus_card` |
| `GET /settings/competitions`, `PATCH /settings/competitions`, `PUT/GET /settings/competitions/travel-template` | M7-D31 |
| `GET /catalogs/disciplines` (existing, extended) | Adds `code`, `kind`, `distanceM`, `windMeasured`, `official` |
| `GET /catalogs/disciplines/programme?categoryId=&sex=` | The N12 programme (M7-D15) |
| `PUT /trainings/:id/content` (existing) | Items accept an optional `disciplineId` (M7-D21 rules; `null` clears; absent keeps the link of the stored item of the same block kind, exercise, distance and measurement, so an editor that does not send the field never erases a link) |
| `GET /me/calendar-feed`, `POST /me/calendar-feed`, `DELETE /me/calendar-feed` | GET → `{ active, createdAt }`; POST creates or rotates → 201 `{ url }` (the only time the URL is returned); DELETE → 204 |
| `GET /calendar/feed.ics?token=` | ICS of open events → 200; 404; 429 |

**Attendance** (`attendance` module, extended)

| Route | Purpose |
| --- | --- |
| `GET /events/:id/attendance` | Event days with their session summary (`marked`, `expected`) or none |
| `POST /events/:id/attendance/:date` | Open → 201 / 200; 400 `date_outside_event`; 409 `event_attendance_disabled`, `event_cancelled`, `attendance_not_open_yet`, `attendance_month_closed` |
| `GET /events/:id/attendance/:date` | The session with records → 200; 404 `attendance_not_open` |
| `PUT /attendance/sessions/:id/records`, `POST …/athletes`, `POST …/athletes/:athleteId/remove` (M6) | Accept event sessions; whole-batch 409 `event_attendance_disabled`, `event_cancelled` |
| `GET /athletes/:id/attendance`, `GET /attendance/report`, `.csv` (M6) | Session rows become `{ source: 'training', … } \| { source: 'event', event: { id, title, type } }` |

Note on the calendar-feed route: the server keeps only the token's hash, so the URL is shown once,
in the answer to `POST`; a user who lost it presses "Gerar novo link" (author's call).

## 6. Schema (DBML v0.9, four migrations, one PR each, in this order)

**S1 · Catalogue** (M7-1): enum `discipline_kind` (`individual`, `relay`, `combined`);
`modalities.code`, `categories.code` (varchar, unique, nullable; backfilled for the default rows by
name: Corrida `running`, Velocidade `sprints`, Meio-fundo `middle_distance`, Fundo `long_distance`,
Barreiras `hurdles`, Campo `field`, Saltos `jumps`, Arremessos `throws`; Iniciação `initiation`,
Sub-14 `u14`, Sub-16 `u16`, Sub-18 `u18`, Sub-20 `u20`, Sub-23 `u23`, Adulto `adult`);
`disciplines` += `code` (unique, nullable), `kind` (not null, default `individual`), `distance_m`
(int, nullable, > 0), `wind_measured` (bool, default false), `official` (bool, default false);
CHECK `kind = 'combined'` ⇔ `measurement = 'points'` (the migration first sets `kind = 'combined'` on existing `points` rows, and the same PR makes the catalog service derive `kind` from the measurement and updates the catalog tests that use `points`); `category_disciplines (category_id, sex,
discipline_id)` PK on all three.

**S2 · Events** (M7-2): enums `event_type` (with `social`), `event_access`, `rsvp`,
`participation_origin` (`convoked`, `joined`), `competition_level`; `file_kind` +=
`event_authorization_template`, `travel_authorization`. Tables:
- `events`: `id`, `title`, `type`, `access` (default `exclusive`), `starts_at`, `ends_at`,
  `location_text`, `city`, `state` (char 2), `level`, `organizer_name`, `description`, `info_url`,
  `results_url`, `show_on_website` (default false), `counts_for_attendance` (default false),
  `requires_travel_authorization` (default false), `authorization_template_file_id` (FK files,
  unique), `cancelled_at`, `cancelled_by`, `cancel_reason`, `created_by`, `created_at`,
  `updated_at`. CHECKs: `ends_at > starts_at`; cancel columns all null or all set; `level` and
  `organizer_name` null unless `type = 'external_competition'`; `show_on_website` ⇒ `access =
  'open'`. Index on `starts_at`. Not created: `banner_file_id` (M9).
- `event_categories (event_id, category_id)` PK.
- `event_participations`: `id`, `event_id`, `athlete_id`, `origin`, `rsvp` (default `pending`),
  `rsvp_by`, `rsvp_at` (CHECK pair), `added_by`, `created_at`. Unique (`event_id`, `athlete_id`);
  index on `athlete_id`. No `authorization_status` (derived, M7-D11).
- `participation_disciplines (participation_id, discipline_id)` PK.
- `travel_authorizations`: `id`, `participation_id`, `version`, `file_id` (FK, unique), `status`
  (`document_status`, default `pending`), `uploaded_by`, `uploaded_at`, `reviewed_by`,
  `reviewed_at`, `review_note`. Unique (`participation_id`, `version`). CHECKs: reviewer columns set
  exactly when status ≠ `pending`; `review_note` set when `resubmit_requested`.
- `event_views (user_id, event_id)` PK, `seen_at`.
- `calendar_feed_tokens`: `user_id` PK, `token_hash` (char 64, unique), `created_at`.
- `foundation_settings` += `cbat_club_code`, `cbat_club_acronym`,
  `travel_authorization_template_file_id` (FK files, unique).
- `athletes` += `cbat_number` (varchar 12, unique), `cbat_inscription_valid_until` (date),
  `sus_card_number` (varchar 15, CHECK `~ '^[0-9]{15}$'`).

**S3 · Marks** (M7-3): enums `result_phase`, `result_status`, `qualification_kind`
(`by_place`, `by_time`, `by_referee`, `by_jury`, `by_draw`), `timing_method` (`electronic`,
`manual`), `mark_context` (`training`, `competition`), `mark_author` (`staff`, `family`),
`training_mark_review_action` (`exclude`, `correct`). Tables:
- `competition_results`: `id`, `participation_id`, `discipline_id`, `category_id` (nullable),
  `phase`, `heat_number` (1–99), `lane` (1–20), `bib` (≤ 10), `position` (1–999), `status`
  (default `ok`), `mark_text`, `mark_value` (numeric > 0; CHECK pair), `timing`, `wind_mps`
  (numeric(3,1), −9.9 to 9.9), `dq_rule` (≤ 20, only with `dq`), `qualification`, `points`
  (0–99999), `attempts` (jsonb, validated by Zod), `notes` (≤ 500), `entered_as`, `created_by`,
  `created_at`, `updated_by`, `updated_at`. Unique (`participation_id`, `discipline_id`, `phase`).
  CHECKs: `status <> 'ok'` ⇒ mark null; `status = 'ok'` ⇒ mark or position present. Index on
  `discipline_id`.
- `personal_marks`: `id`, `athlete_id`, `discipline_id`, `date`, `context`, `mark_text`,
  `mark_value` (not null, > 0), `timing`, `wind_mps`, `competition_name`, `level`, `city`, `state`,
  `position`, `notes`, `entered_as`, `created_by`, `created_at`, `updated_by`, `updated_at`. CHECK
  `competition_name` set exactly when `context = 'competition'`. Index (`athlete_id`,
  `discipline_id`).
- `training_mark_reviews`: PK (`feedback_id`, `item_id`, `set_number`), `action`,
  `original_value` (numeric, not null), `corrected_text`, `corrected_value` (set exactly when
  `correct`), `reason`, `reviewed_by`, `reviewed_at`.
- `athlete_record_highlights (athlete_id, discipline_id)` PK, `position`.
- `training_items.discipline_id` (FK, nullable), CHECK null unless `records_result`.

**S4 · Event sessions** (M7-4): `attendance_sessions.assignment_id` drops NOT NULL (its unique
stays); `event_id` (FK events, nullable); unique (`event_id`, `date`); CHECK
`num_nonnulls(assignment_id, event_id) = 1`. The PR also narrows the M6 code where the Drizzle type
of `assignmentId` becomes `string | null` (guards on the assignment paths, no behaviour change) so
`pnpm typecheck` stays green, and the panel's generated types if any route schema changes (none
should in S4).

No foreign key cascades. No backfill except the codes of S1. The DBML moves to v0.9 across the four
PRs (each updates its tables); the `athlete_documents.event_participation_id` note says "unused,
travel authorizations live in `travel_authorizations` (M7-D11)".

## 7. Amendments to earlier specs

### 7.1 System spec (`2026-11-12-escolinha-jp-system-design.md`)

- **§3.2 Roles:** Coach adds "event convocations, event roll calls, competition results"; Athlete
  and Guardian add "events (join open events, RSVP), own competition results and personal marks".
- **§4.6 Attendance:** the two `[PROVISIONAL: M7]` notes become: an event counts only when marked
  "Conta na frequência" (unchecked by default, changeable until the event's last day); one session
  per event day; frozen list = RSVP yes (open event) or convoked minus RSVP no (exclusive); an
  unchecked or cancelled event's sessions count for nobody (M7-D32 to D35).
- **§4.7 Calendar and competitions** is replaced by: events of every type, open or exclusive
  (M7-D2, D4); convocation by coaches and management, joining open events, RSVP by athlete or
  guardian (last wins); checklist with documents on the event date; travel authorization for minors
  in its own table; results with CBAt per-phase data and derived medals; **personal marks and
  records from competition results, training repetitions linked to a discipline and marks the
  athlete adds**, with a competition-only filter, the fastest-speed card, highlights, charts per
  discipline and no ranking (M7-D15 to D29); Agenda; panel notices, no email; Google Calendar
  button and ICS feed of open events. "Training results feed per-exercise progress charts, not
  official records" is removed. "A database view" becomes "a query".
- **§4.10:** "events marked for the website" are open events only.
- **§4.11:** Configurações adds Competições (CBAt club code, acronym, default travel template); the
  discipline catalogue is seeded from CBAt Norma 12 with stable codes.
- **§11 Open items:** "travel authorization template": a draft exists, the client must review it;
  "event types editable": still a fixed enum, now with `social`.
- **§12 D15** is replaced by: "Personal records per athlete and discipline from competition
  results, training repetitions linked to a discipline and athlete-entered marks; disciplines
  define measurement, direction, kind and spec; no ranking (M7-D23, D27)."

### 7.2 M5 (`2026-12-01-m5-groups-and-trainings-design.md`)

- **§2 Not in M5** "per-exercise progress charts and personal records (M7)": delivered per
  discipline (M7-D29).
- **M5-D6:** the content lock does not cover `training_items.discipline_id` (M7-D21).
- **M5-D7:** an item that records results may point to a discipline of the same measurement; its
  repetitions are personal marks (M7-D20). `parseMark` gains forms that training items also accept
  (harmless; `points` still refused for items).
- **M5-D14 / K:** the athlete's training marks are also read, through records and charts, by
  coaches of the athlete (M7-D28).
- **M5-D13 / feedback:** staff still never write the answer; they review marks separately (M7-D22).
- **§4.2:** "Minha área" → Treinos is renamed Agenda (M7-D14); M5-D22 badges extend to events.

### 7.3 M6 (`2026-12-04-m6-attendance-design.md`)

- **M6-D1:** a session is a roll call opened on a scheduled training **or on one day of an event**
  marked "Conta na frequência".
- **M6-D3:** for an event session the managers are management, admin and any coach.
- **M6-D4:** for an event, the roll call opens from that event day on, under M7-D33.
- **M6-D5:** for an event, the frozen list of M7-D33, then the same adjustments.
- **M6-D6:** also `/chamada/evento/:eventId/:date`, with no IndexedDB version change (M7-D34).
- **M6-D16** is replaced by M7-D33.
- **M6-D17:** event sessions count only while the event counts and is not cancelled (M7-D35).
- **M6-D19, D20:** event sessions appear in the athlete's month and the report with the event's
  title; coaches read event sessions (any coach manages them).
- **M6-D24:** its counterpart for events is M7-D36.

### 7.4 M4

- Document types seed adds `cpf_copy`, `sus_card`, `cbat_lgpd_term` (M7-D30).
- The athlete profile gains the CBAt section; the coach projection of M5-D1 adds the CBAt number
  and validity, never the SUS number.

## 8. Tasks, order and interfaces

Each task is one Linear issue, one branch (the issue ID), one small PR into `dev`. Schema PRs go
first, alone, one at a time (S1 → S2 → S3 → S4), each merged before the next starts. No other task
changes the schema. "Proves" lists what the tests must show (failing first, pasted in the PR).

### Phase A — spec, schema, shared rules

| Task | Title | Lane | Blocked by | Model | Labels | Proves |
| --- | --- | --- | --- | --- | --- | --- |
| M7-0 | Land the M7 spec and the CBAt catalogue; amend system spec §3.2, §4.6, §4.7, §4.10, §4.11, §11, D15, and add amendment notes to M5 and M6 | docs | — | Haiku | docs | `pnpm agents:check` and prettier clean; links resolve |
| M7-1 | Schema S1: discipline codes, kinds, distance, wind, official; modality and category codes with backfill; category programme table | backend | M7-0 | Sonnet | db | Migration up on a database with the M4 seed; backfill sets codes on default names only, a renamed row stays null; CHECK kind/points rejects a bad row |
| M7-2 | Schema S2: events, participations, disciplines per participation, travel authorizations, views, calendar tokens, settings and athlete CBAt columns | backend | M7-1 | Sonnet | db | Every CHECK and unique of §6 S2 rejects its bad row (table test); DBML updated |
| M7-3 | Schema S3: competition results, personal marks, training mark reviews, highlights, item discipline link | backend | M7-2 | Sonnet | db | Same, for S3; existing feedback tests still green |
| M7-4 | Schema S4: event source on attendance sessions | backend | M7-3 | Sonnet | db | CHECK one source; unique (event, date); full M6 integration suite green with no behaviour change |
| M7-5 | Shared marks and records: `parseMark` / `formatMark` additions, wind, `pickRecord`, `averageSpeedKmh`, `suggestDisciplines`, medal derivation, Zod for results, personal marks and reviews, pt-BR labels | backend | M7-0 (parallel with M7-1..4) | Sonnet | contracts | Table tests: `17:45`, `1:02:35`, `2.21.43`, `12.5` still seconds, points edges, both directions, ties (earliest, then competition), speed rounding, the suggestion table of M7-D21 (`6x100m`, `1.000`, `1,5 km`, `barreiras 80m`, `salto em distância`), relays excluded |
| M7-6 | Shared event rules: event days in Rio Verde, `travelAuthorizationRequired`, `rollCallExpected` (open/exclusive), RSVP and join windows, `attendanceToggleOpen`, checklist evaluation (documents on date, CBAt warnings, "Pronto"), Google link builder, ICS text builder, Zod for event forms, labels and audit labels | backend | M7-0 (parallel) | Sonnet | contracts | Table tests at edges: 17 vs 18 on the event date, start instant for RSVP, last day 23:59:59 vs 00:00 for the toggle, a 14-day vs 15-day event across DST-free Rio Verde, document expiring the day before vs on the day, ICS escaping of commas and newlines |
| M7-7 | Permissions: `events`, `eventParticipations`, `travelAuthorizations`, `competitionResults`, `personalMarks`, `trainingMarks`, `athleteMarks`, `athleteCbat`, `athleteEvents`, `calendarFeed`, competitions settings; event branch of `managesSession`; `permissions-rbac` skill updated | backend | M7-5, M7-6 | **Opus** | api, security | Matrix unit tests for every cell of §4.1 with denied cases: family on an exclusive event without participation, coach on checklist and authorizations, athlete uploading, family editing a staff row, coach not of the athlete on marks |

### Phase B — backend API (one backend agent at a time; pairs marked ‖ touch disjoint modules and may run as two backend agents if the Tech Lead chooses)

| Task | Title | Blocked by | Model | Labels | Proves |
| --- | --- | --- | --- | --- | --- |
| M7-8 | Catalogue seed (6 new modalities, 81 disciplines = 74 official + 7 extra, programme, document types by code) and disciplines API fields and programme route (the form fields are M7-27); the base category and modality inserts carry their codes, so a new database and an upgraded one end alike; 409 `discipline_in_use` | M7-1, M7-7 | Sonnet | api | Seed twice = same rows; a renamed or deactivated seeded discipline is not touched; programme for Sub-16 F matches the catalogue file; a fresh database and an upgraded one end with the same codes and no duplicates; seed tests updated to the new counts |
| M7-9 | Events API: list with visibility and participant counts, read with views, create, edit (access change, toggle date lock), cancel, delete, templates, seen; competitions settings. Guards that depend on roll calls belong to M7-18; the pending count of the list to M7-11 | M7-2, M7-7, M7-8 | **Opus** | api, security | Family never gets an exclusive event without participation (list, read, template: 404) and gets it after convocation; 409 codes of §5; audit before/after; `show_on_website` on exclusive 400 |
| M7-10 | Convocation, join, RSVP, participant list (staff and coach views), disciplines per participation, remove | M7-9 | **Opus** | api, security | Group snapshot skips inactive and later joiners; concurrent convocations insert once; RSVP after start 409 for family, 200 for staff with audit; coach view has no checklist field (schema-level); join on exclusive 404 |
| M7-11 | Travel authorization API, the management checklist (documents on the event date, CBAt warnings, "Pronto") and the pending count on the event list | M7-10 | **Opus** | api, security | Coach 404/403 on every authorization route; version rules and 409s; download headers; required only for minors on the start date; "Pronto" false for missing, pending and resubmit |
| M7-12 | Athlete CBAt data API (may run beside M7-13) (read, update, coach projection without SUS, audit redaction) | M7-2, M7-7 | Sonnet | api, security | Coach response schema has no `susCardNumber`; audit row redacts it; unique CBAt number 409 |
| M7-13 | Competition results API (create, edit, delete, event results, family rules, derived medal) | M7-3, M7-10 | Sonnet | api, security | Status/mark CHECKs as 400s; family on staff row 403; `event_not_started`; unique phase 409; audit before/after |
| M7-14 | Personal marks, training mark reviews, item discipline link (route and content PUT) | M7-3, M7-13 | **Opus** | api, security | Staff never write `training_item_results`; review lapses after the family changes the value; `expectedValue` 409; link refused for points, relays, mismatched measurement; link allowed on a locked training by owner and management only |
| M7-15 | Records, speed, marks list and chart series, highlights | M7-14 | Sonnet | api, security | The three origins combine; excluded reps out, corrected reps with corrected value; cancelled events out; relay out; origin filter; no route lists two athletes |
| M7-16 | Agenda events route and `/me/event-notices` | M7-10, M7-11 | Sonnet | api, security | Open events without participation appear, exclusive ones only with one; counts per athlete acted for; management count of pending authorizations |
| M7-17 | ICS feed and per-user token | M7-9 | **Opus** | api, security | Token stored only as hash; rotate kills the old one; inactive user 404; feed has only open events, cancelled with STATUS:CANCELLED, no description; the token never appears in captured logs (log stream assertion); 429 |
| M7-18 | Event roll call API: open and read by event day, frozen list, checkbox gate, managers, participation on add, cancel, delete, date-change and closed-month guards; minimal panel type narrowing so `apps/web` stays green | M7-4, M7-10 | **Opus** | api, security | Open twice at once = one session; list rules per access; unchecked or cancelled → 409 on open and marks; guards answer their 409s; training sessions unchanged (M6 suite green) |
| M7-32 | Frequency, athlete month, report, CSV and monthly email with event sessions; minimal panel type narrowing | M7-18 | **Opus** | api, security | Unchecked or cancelled → the month percentage drops the session, re-check restores; event title in the rows; training numbers unchanged (M6 suite green) |

### Phase C — panel (one frontend agent at a time)

| Task | Title | Blocked by | Model | Labels | Proves |
| --- | --- | --- | --- | --- | --- |
| M7-19 | Panel events: `/eventos` list, form, detail (Detalhes), cancel and delete, nav item | M7-9 | Sonnet | web | Fields shown by type; "Mostrar no site" disabled unless Aberto; coach sees no management action; 360 px snapshot of the list |
| M7-20 | Panel participants tab: convoke groups and athletes, RSVP on behalf, disciplines, remove, checklist, authorization review and the review badge on "Eventos" for management | M7-10, M7-11, M7-19 | Sonnet | web | Coach sees no checklist column; review dialog requires a note for "Pedir novo envio"; skipped list after convocation |
| M7-21 | Panel results tab with CBAt per-phase form | M7-13, M7-19 | Sonnet | web | `invalid_mark` message; wind field only when measured; status clears mark; rows sorted by name |
| M7-22 | Panel Minha área → Agenda: week with events, open events and "Participar", family event page with RSVP, Google button, notices block, Início "Hoje", tab badge, `?aba=treinos` alias | M7-16, M7-19 | Sonnet | web | Old `?aba=treinos` link opens Agenda; RSVP disabled after the start; "Nova" disappears after opening |
| M7-23 | Panel family travel authorization: template download, upload, versions and note; "Lançar meu resultado" on own participation | M7-11, M7-13, M7-22 | Sonnet | web | Upload hidden for the athlete and coaches; resubmit state shows the note; family cannot edit a staff result |
| M7-24 | Panel profile "Marcas": speed card, highlights, records with origin filter, history, add/edit/delete personal marks, staff review actions | M7-15 | Sonnet | web | Family edit buttons only on family rows; "Corrigida pela equipe" and "Não conta nos recordes" labels; no screen lists two athletes |
| M7-25 | Panel progress charts per discipline with table alternative | M7-24 | Sonnet | web | Chart and table show the same points; competition points distinct; empty state |
| M7-26 | Panel training editor: discipline per item with suggestion, editable after the lock | M7-14, M7-8 | Sonnet | web | Single exact suggestion pre-selected but unsaved until confirmed; several candidates listed; field available on a locked training for the owner |
| M7-27 | Panel CBAt and settings: profile CBAt section, Configurações → Competições, Provas fields and programme view, Minha conta → Agenda no Google | M7-8, M7-12, M7-17, M7-9 | Sonnet | web | SUS hidden for coaches; link shown once after "Gerar novo link"; programme view per category and sex |
| M7-28 | Panel event roll call offline: `/chamada/evento/:eventId/:date`, stored source without IndexedDB version change, stored roll calls and banner links, Chamada tab of the event | M7-18, M7-19 | **Opus** | web | A v1 database with queued training marks from the M6 code is sent after the upgrade; event marks queue offline and sync; `event_attendance_disabled` moves marks to "não enviadas" with the reason |
| M7-29 | Panel attendance views with event sessions (athlete month, report rows, CSV labels) | M7-32, M7-28 | Sonnet | web | Event rows show the event title; unchecked event rows absent |

### Phase D — proof

| Task | Title | Blocked by | Model | Labels | Proves |
| --- | --- | --- | --- | --- | --- |
| M7-30 | E2E competition flow: management creates an exclusive competition requiring authorization, a coach convokes a group, a guardian answers and uploads, management approves, a coach records a result, the profile shows the record; another family gets 404 | M7-20, M7-21, M7-23, M7-24 | Sonnet | web | Passes on mobile and desktop projects |
| M7-31 | E2E open event and training marks: management creates an open event counting for attendance, an athlete joins, a coach takes the roll call offline and syncs, the athlete's month shows it; a training item linked to 100 m, the athlete answers, the record and speed card appear | M7-22, M7-26, M7-28, M7-29 | Sonnet | web | Passes on mobile and desktop projects |

### Dependency map (summary)

Backend lane: M7-1 → M7-2 → M7-3 → M7-4 (schema, one at a time), with M7-5 ‖ M7-6 alongside;
then M7-7 → M7-8 → M7-9 → M7-10 → M7-11 → M7-12 → M7-13 → M7-14 → M7-15 → M7-16 → M7-17 → M7-18 → M7-32
(M7-12 may run beside M7-13; M7-17 beside M7-16). Frontend lane: M7-19 (after M7-9) → M7-20 →
M7-21 → M7-22 → M7-23 → M7-27 → M7-26 → M7-24 → M7-25 → M7-28 → M7-29, each when its backend
blockers are merged. Then M7-30, M7-31, the milestone review (reviewer subagent over the M7 range
with the anti-goals of §2) and its fixes.

**Size:** 33 issues (1 docs, 4 schema, 2 shared, 1 permissions, 12 API, 11 panel, 2 E2E), plus the
usual ≈ 8–10 follow-up PRs from reviews: ≈ 41–43 PRs. At the M6 pace of 5–6 PRs a day with one
reviewer and one merger, **7 to 8 working days**; the backend lane (18 serial PRs) is the critical
path. Mateus accepted the scope "independente do prazo"; M8 and M9 start after M7 or in parallel
lanes only on disjoint modules.

### Linear issues (created 2026-12-07)

| Task | Issue |
| --- | --- |
| M7-0 | DEV-215 |
| M7-1 | DEV-216 |
| M7-2 | DEV-219 |
| M7-3 | DEV-221 |
| M7-4 | DEV-224 |
| M7-5 | DEV-217 |
| M7-6 | DEV-218 |
| M7-7 | DEV-220 |
| M7-8 | DEV-222 |
| M7-9 | DEV-225 |
| M7-10 | DEV-226 |
| M7-11 | DEV-229 |
| M7-12 | DEV-223 |
| M7-13 | DEV-230 |
| M7-14 | DEV-233 |
| M7-15 | DEV-239 |
| M7-16 | DEV-234 |
| M7-17 | DEV-227 |
| M7-18 | DEV-231 |
| M7-19 | DEV-228 |
| M7-20 | DEV-236 |
| M7-21 | DEV-237 |
| M7-22 | DEV-240 |
| M7-23 | DEV-243 |
| M7-24 | DEV-244 |
| M7-25 | DEV-245 |
| M7-26 | DEV-241 |
| M7-27 | DEV-232 |
| M7-28 | DEV-238 |
| M7-29 | DEV-242 |
| M7-30 | DEV-246 |
| M7-31 | DEV-247 |
| M7-32 | DEV-235 |

## 9. Execution and agents

As in M6 §8: `task-intake` first; failing tests first, pasted in the PR; branch = issue ID; PR into
`dev`; no AI attribution; never merge; no waiting on CI (one PR query after the push); generated
client never merged by hand. Security-labelled issues run `security-checklist` and
`securitymaxxing:diff`. The Tech Lead's mutation checks: the exclusive-event filter in list, read,
agenda, notices and ICS; the coach projection without checklist fields; the minor rule on the start
date; the record direction and the relay exclusion; the review lapse rule; the checkbox gate in the
frequency joins; the offline compatibility test.

## 10. Definition of done

- Every route in §5 has integration tests including 401, 403/404 and "database unchanged" denied
  cases; every policy has matrix tests (§4.1); shared rules have the table tests listed in §8.
- No anti-goal of §2 is violated (the milestone review checks each one).
- CI green; `pnpm api:check` clean; M7-30 and M7-31 pass on mobile and desktop.
- The M6 test suites pass unchanged except where §7.3 amends behaviour.
- System spec, M5/M6 amendment notes, DBML v0.9 and the `ui-language-ptbr` glossary (Agenda,
  Convocação, Evento aberto / exclusivo, "Vou" / "Não vou", Autorização de viagem, Marca pessoal,
  Recorde pessoal, Prova, Eliminatória, Final por tempo, Manual / Eletrônica, Não iniciou, Não
  terminou, Desclassificado, Sem marca válida) updated.
- Hands-on checks go to DEV-209 (no per-milestone staging check).

## 11. Left to the builder

Card and form layout within `brand-guidelines` and `web-feature-structure`; exact pt-BR copy within
`ui-language-ptbr`; the chart implementation (no heavy dependency); page sizes; index names; the
attempts editor's look; whether the Agenda merges the week and events queries in one hook; the
programme view's layout; how many past days the Agenda pre-loads.

## 12. Defaults approved with the spec (pt-BR)

Aprovados por Mateus em 2026-12-07 junto com a especificação. Ele avisou que muita coisa de
eventos, competições e resultados deve mudar com o uso.

1. **Confirmar as decisões da rodada 3 que ainda não confirmou:** recordes só por prova do catálogo
   (provas oficiais da CBAt + 30 m, 40 m, 50 m, 300 m, 600 m, meia maratona e maratona; "1 km",
   "3 km", "5 km" = 1.000 m, 3.000 m, 5.000 m); o treinador escolhe a "prova" de cada exercício (o
   sistema sugere pela distância digitada); "velocidade mais rápida" = velocidade média da melhor
   marca (km/h), não pico de GPS; avisos só no painel + botão "Adicionar ao Google Agenda".
   *Padrão: como descrito.*
2. **Outras famílias não veem quem mais vai a um evento** (nem em evento aberto): cada família vê só
   os próprios atletas. *Padrão: ninguém de fora vê a lista.*
3. **Revezamento não entra nos recordes pessoais** (é marca da equipe); aparece só no histórico de
   resultados. *Padrão: fora dos recordes.*
4. **"Conta na frequência" pode ser alterado até o fim do último dia do evento** (lemos "até a data
   do evento" incluindo o próprio dia). *Padrão: até 23:59 do último dia.*

## 13. Not M7 — noted for M10

- **Invitation email volume:** loading about 150 athletes (Mateus, 2026-12-07) plus their guardians
  sends more invites than Resend's free plan allows per day (100/day, 3,000/month; research §6(a)),
  and the outbox has no daily-quota handling: a 429 after the cap burns the 5 attempts in about 8
  minutes and fails. M10 must either move to a paid plan (open question to Mateus) or make the
  worker treat a daily-quota 429 as "retry after midnight UTC" and spread the data-load invites over
  days. Not built in M7 (M7 sends no email).
- The draft travel authorization term must be reviewed by the client (and their lawyer) before
  management uploads it as the default (catalogue appendix).
- Unverified facts carried by this spec: wind measurement in 75 m, 150 m and 80 m hurdles (seeded
  as not measured); Google's ICS refresh delay and the `action=TEMPLATE` parameters; whether the
  Goiás federation has norms of its own; the ECA / CNJ form requirements cited in the term draft.

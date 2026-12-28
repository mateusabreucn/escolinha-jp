# M4 — Enrollment & Athletes (milestone spec)

> **Status:** draft for review · **Date:** 2026-11-24 · **Window:** to be set by Mateus (see §12)
> **Parent:** `2026-11-12-escolinha-jp-system-design.md` (§3 access model, §4.2 enrollment, §4.3
> athletes, §4.4 documents, §4.11 settings, §5.2 files)
> **Builds on:** `2026-11-23-m3-identity-and-access-design.md` (sessions, `can()`, audit, outbox)
> **Data model:** `docs/database/schema.dbml` v0.5 → v0.6 (tables `files` … `athlete_documents`)
> **Execution:** an orchestrator session runs the issues below with subagents. This spec doubles as
> the plan: §7 gives the order and the interfaces each task produces. No separate plan document.

## 1. Goal

At the end of M4, a family enrolls a child through a public form on the phone, management
approves it, and that approval creates the athlete, links the guardians (reusing people who
already exist, by CPF) and invites them by email. Guardians and athletes log in, pick whose area
they are looking at, keep the profile current and send documents; management reviews them. The
lists the rest of the system depends on (categories, levels, modalities, document types,
locations) are editable without code.

**Why now:** M4 is on the critical path (M1 → M3 → M4 → M5 → M6). Groups (M5), attendance (M6)
and convocations (M7) all need athletes, and the client's first real test is the enrollment flow.

## 2. Scope

**In M4:**

- Catalogs: categories (with the computed category rule), technical levels, modalities (two
  levels), disciplines, document types, locations. Default seed. "Configurações" screens.
- File storage: private R2 bucket, checked uploads, downloads streamed through the API.
- Public enrollment form, enrollment queue, approval with CPF matching, guardian and athlete
  invites.
- Athletes: list, profile (personal, sport, health, socioeconomic, photo, guardians, history),
  locked fields, level and modality history, status.
- Documents: per-athlete digital folder, versioned uploads, review, resubmission email.
- Derived roles (`athlete`, `guardian`) and the context switcher ("Minha área").
- Self-hosted Barlow fonts (existing DEV-92).
- E2E of the system spec's first critical flow (enrollment → approval → first login), extended to
  the first document.

**Not in M4:** coach access to athletes (arrives with groups in M5, M4-D7); groups, trainings,
attendance; travel authorizations and competition documents tied to events (M7; the
`event_participation_id` column exists but stays empty); captcha (M4-D2); the prefecture's
socioeconomic model (client open item; `extra` stays unused); notifications to management about
new enrollments; data import of current students (M10).

**Anti-goals** (a failure even if it "works"):

- A route that returns health or socioeconomic data to someone outside the system spec's tier
  table (§3.3), or mixes those fields into a response of another tier.
- A guardian reaching an athlete they are not linked to, by id guessing, through a file download,
  the history or a document.
- Approval creating a second person for a CPF that already exists, or overwriting an existing
  person's data with what a stranger typed in a public form.
- A file served with the client's declared type, from a client-chosen key, or without a
  permission check on that request.
- Health or socioeconomic values in logs, audit entries, error messages or email bodies.
- The public form or its response revealing whether a CPF or email is already known.
- An anonymous upload served to anyone but management, or moved to an athlete before approval.

## 3. Decisions

From the system spec (not reopened): one row per human in `people`; CPF unique and required for
athletes and guardians; CPF and birth date locked after registration (admin and management
edit); category computed, never stored; approval matches existing people by CPF; documents
versioned, nothing deleted; data tiers as in §3.3; audit with sensitive values redacted.

Made for M4 (tech lead's calls, reviewable by Mateus; the ones marked ★ need his explicit yes):

| #       | Decision |
| ------- | -------- |
| M4-D1 | Approved. The public form is a panel route, `/inscricao`, on the panel's host. Same origin as the API, so the M3 Origin check and the strict CSP stay as they are. It is not linked from the panel menu or the public site. Staff (admin, management, coaches) get a **Copiar link de inscrição** button in the panel to send the URL to new athletes' families (system spec §4.2). The public site may link to it later (M9) if the client wants. This answers the open point from the M3 review. |
| M4-D2 | Approved. Anti-spam without a captcha in M4: rate limit `POST /public/enrollments` to 30 per hour per IP (10 until DEV-146, raised so families sharing the foundation's Wi-Fi on an enrollment day are not blocked; M4-D27), a 64 KB limit on the `snapshot` part (the files have their own limits, M4-D3) and a hidden honeypot field. A captcha (Cloudflare Turnstile) is added only if spam shows up; it needs a CSP change. Answers the system spec's "captcha decided during M4". |
| M4-D3 | Approved: the public form accepts documents. Limits: up to 6 files per submission, each PDF, JPEG, PNG or WEBP up to 10 MB (type detected from the content, as M4-D5), 30 MB in total. The files travel in the same `multipart` request as the snapshot. Each file is stored with `kind: enrollment_document` and no uploader, linked to the enrollment and not to any athlete. Only management and admin download them (`GET /enrollments/:id/files/:fileId`); nobody else, including the family, sees them before approval. On approval (M4-7) each file becomes version 1 of its document type in the athlete's folder, in the same transaction. A rejected enrollment keeps its files, since nothing is deleted in M4. Files open inline in a new tab, where the browser's viewer offers the download (Mateus's decision, 2026-11-28). They are served only with the type detected from the content, from the allowlist above, with `Content-Disposition: inline`, `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`, and are never executed. **Known gap:** no malware scanning in M4; it is a candidate for M10. The document types offered are the seed's enrollment types (§4.4), all optional in the form because the list is still a client placeholder. |
| M4-D4 | Approved. Files are **streamed through the API** after each request's own permission check, instead of short-lived signed R2 URLs. It keeps the CSP at `'self'`, keeps R2 credentials and bucket names server-side, and makes the session cookie the only key. Volume is small (hundreds of athletes). Amends system spec §5.2 (decision-log entry D26 after approval). |
| M4-D5   | Storage: `STORAGE_DRIVER` = `r2` or `local`; staging and production refuse `local`. Keys `files/<uuid>`, generated by the server. Type detected from the content (`file-type`), never from the client. Documents: PDF, JPEG, PNG, WEBP up to 10 MB. Photos: JPEG, PNG, WEBP up to 5 MB. Nothing is deleted from storage in M4. |
| M4-D6   | Derived roles are loaded per request: `athleteIds` from `athletes.person_id`, `guardianOfAthleteIds` from `athlete_guardians.guardian_person_id`. `GET /auth/me` adds `derivedRoles` and `actingFor`. The context switcher is a panel choice only (the athlete id is in the URL); the API never keeps a "current context" and checks the athlete id on every request. |
| M4-D7   | Coaches have no access to athletes in M4. Access arrives with groups in M5 (system spec §3.3: coaches see health data of athletes in their groups). |
| M4-D8   | Matching by CPF: an existing person is linked, **never overwritten**. The approval preview shows the differences between the form and the stored person; management edits the person afterwards if needed. An athlete CPF that already has an athlete record blocks approval (`already_athlete`). |
| M4-D9   | Logins on approval: invite each guardian with an email, the athlete if adult and with an email, and a minor who gave their own email. A person who already has a login gets no new invite; the new athlete appears in their switcher on the next request. An email already used by **another** person's login blocks approval (`email_conflict`); management corrects the snapshot. Invited users have no stored roles; their access is derived. |
| M4-D10  | Minor = under 18 on the date in question (submission for the form, approval for the approval, today for the documents folder). A minor needs at least one guardian. The first guardian in the form becomes the primary guardian. |
| M4-D11  | Enrollment statuses: `pending` → `in_review` (optional step) → `approved` or `rejected`. Management may edit the snapshot while `pending` or `in_review` (typos), audited. Rejecting needs a reason. **No email on rejection** in M4: management contacts the family. Approved. |
| M4-D12  | Duplicate submissions are accepted and the response is identical, so nobody learns whether a CPF is known. The queue flags "possível duplicata" when the athlete's CPF matches another open enrollment or an existing person. |
| M4-D13  | Protocol `INS-<year of submission>-<NNNN>` from one database sequence (the number keeps growing across years). Registration number from another sequence, shown as `#001`. |
| M4-D14  | Category: age in the reference year = reference year − birth year (CBAt). The reference year is the current year. `categoryFor` lives in `@escolinha/shared`; the athletes list filters by category by turning the range into birth years in SQL. |
| M4-D15  | Tiers are separate routes: the profile (personal + sport), health, and socioeconomic each have their own route and policy action, so no response schema mixes tiers and an unauthorised tier is never even requested by the panel. |
| M4-D16  | Who edits what: management and admin edit everything. The athlete themself and every linked guardian edit personal data (not CPF or birth date), contact, address, school, sizes, health, socioeconomic data and the photo, and upload documents. Level, modalities, status and guardian links: management and admin only. A minor with their own login has the same rights as their guardians. |
| M4-D17  | Client open items get placeholders, editable later without code: document types seeded as "a confirmar com a fundação"; socioeconomic uses the four DBML fields and leaves `extra` empty until the prefecture model arrives. |
| M4-D18  | Audited actions in M4: `enrollment.submit` (no actor), `enrollment.update`, `enrollment.start_review`, `enrollment.approve`, `enrollment.reject`, `athlete.create`, `athlete.update`, `athlete.level_change`, `athlete.modality_add`, `athlete.modality_end`, `athlete.status_change`, `athlete.health_update`, `athlete.socioeconomic_update`, `athlete.photo_update`, `person.create`, `person.update`, `guardian.link`, `guardian.update`, `guardian.unlink`, `user.invite`, `document.upload`, `document.approve`, `document.request_resubmission`, `catalog.create`, `catalog.update`, `catalog.deactivate`, `catalog.reactivate`. |
| M4-D19  | Health fields (blood type, allergies, medical notes) and every socioeconomic field are `sensitiveFields` in every audit call, including edits of the enrollment snapshot (field paths only). |
| M4-D20  | Requesting a document resubmission queues a `document_resubmission` email (pt-BR, document type name and a link to the panel; never the file or the reviewer's note) to the athlete's login and each linked guardian's login. |
| M4-D21  | Enrollment files in the schema (DBML v0.6). `files` gets `kind` (`file_kind`: `enrollment_document`, `athlete_document`, `athlete_photo`, `site_image`; NOT NULL). A new table `enrollment_files` (`enrollment_id`, `file_id` unique, `document_type_id`, `created_at`) links each file uploaded with a public enrollment to its enrollment and document type. **Download permission is derived from the link tables** (`enrollment_files`, `athlete_documents`, `people.photo_file_id`), never from `kind`, which is only a consistency label. On approval each file becomes version 1 in `athlete_documents`, with `athlete_documents.enrollment_id` recording where it came from; the `enrollment_files` row stays. No foreign key cascades. The 6-files-per-enrollment limit lives in the API (DEV-124), not in the database. Answers the conflict between M4-D3 and DBML v0.5. |
| M4-D22 | Amends M4-D9 (Mateus's decision, 2026-11-28). A person matched by CPF who has no login is invited only when the form's email equals their stored `contact_email` (compared trimmed and lower-cased). If it differs, or no contact email is stored, the login outcome is `email_unverified`: the approval goes ahead, no user and no invite are created for that person, and management invites them later through the guardian invite route (M4-12). It is not a blocking problem. People created from the form keep the M4-D9 behaviour. This stops a stranger's email from becoming the login of a person who already exists. |
| M4-D23 | Amends M4-D16 (Mateus's decision, 2026-11-30). Two fields of `PATCH /athletes/:id` get narrower rules. **Contact email:** only the athlete themself, management and admin change it; a linked guardian gets 403 `locked_field` (action `athletes.updateContactEmail`). M4-D22 trusts the stored `contact_email` to send an invite, so a guardian who could edit it could set an adult athlete's email to their own, name that adult as a guardian in a new enrollment, and receive the adult's invite on approval. **Image consent:** a minor athlete (under 18 today in Rio Verde, `isMinorOn`; no stored birth date counts as a minor) may withdraw their own consent but not give it; linked guardians, management and admin set either value, and an adult athlete sets their own (action `athletes.grantImageConsent`). Under LGPD art. 14 a minor's data needs a guardian's consent. As for CPF and birth date, sending the field at all counts, even with the stored value; nothing is saved and the message names the field. Audit and `imageConsentAt` behave as before. |
| M4-D24 | Amends M4-D22 (tech lead's call in DEV-130, from Mateus's review comment of 2026-11-30). An adult **athlete** matched by CPF can also get `email_unverified`, and the guardian invite route cannot reach them. `POST /athletes/:id/invite` (action `athletes.invite`, management and admin) invites the athlete's own person with the guardian invite's rules: the stored `contact_email` only, never an email typed in the request; a person with an active or inactive login gets 409 `has_login`; an invited one gets a fresh invite; no contact email is 409 `no_contact_email`; an email that is another person's login is 409 `email_conflict`; audited as `user.invite`. A minor today in Rio Verde (`isMinorOn`; no stored birth date counts as a minor) gets 409 `athlete_minor`: a minor's family is reached through the guardian invite. Guardian links are audited on entity `athlete_guardian` with the athlete's id, the guardian named by `guardianPersonId` in the changes (the approval too), and the athlete's history lists them. |
| M4-D25 | Documents API details (tech lead's calls in DEV-132, M4-16). **Folder:** only active types that apply today (minors-only while the athlete is a minor in Rio Verde, no stored birth date counting as a minor), ordered by requirement then name; versions of a type that no longer applies are kept and still downloadable, just not listed. Status per type: `missing`, the latest version's stored status, or `expired` for an approved version whose `expires_at` is before today (valid on the day itself). The reviewer's note is shown to the family in the folder; the email never carries it (M4-D20). **Upload:** multipart with one `documentTypeId` part and one `file` part; a type that is inactive, unknown or minors-only for an adult is 400 `invalid_document_type`. Uploads lock the athlete's row, so concurrent ones get consecutive versions; a unique-key clash would be 409 `version_conflict`. At most 3 documents are read at once across the API (429 `rate_limited`), as for photos. **Review:** only the latest version (409 `not_latest_version`). Approve needs `pending`; request-resubmission accepts `pending` or `approved` (a wrong or expired document, which clears `expires_at`); otherwise 409 `already_reviewed`. The queue lists latest pending versions, oldest first. Audit entity `athlete_document` with the version's id; `reviewNote` is recorded by name only. **Email:** to each active or invited login of the athlete and linked guardians (inactive and deleted logins skipped), once per login, linking to `/minha-area/<athleteId>?aba=documentos` (DEV-146). |
| M4-D26 | Amends M4-D8 and M4-D22 (tech lead's call in DEV-144). `PATCH /athletes/:id/guardians/:personId` also takes `contactEmail` (trimmed, lower-cased; `null` or `""` clears it) and `phone`, so management and admin can correct a matched guardian's stored contact data and the invite (M4-D22) has an email to send to. It is safe because staff are already trusted with this field (M4-D23), the route stays staff only (403 for guardians, the athlete and coaches), and the invite still goes only to a stored email, never one typed in the invite request. The person row changes for every athlete they are linked to, audited as `person.update` on entity `person` (the link fields keep `guardian.update`). A login email is never changed here: that stays the M3 users route. |
| M4-D27 | Review fixes before staging (DEV-146; items 3 and 6 are Mateus's decisions of 2026-11-30). **Same email for a minor and a guardian (amends M4-D9):** when a minor athlete's form email equals one of the form's guardian emails, the approval plans `no_email` for the athlete, since the guardian's login already covers the child; it never blocks. Two guardians with the same email still give `email_conflict`, with a message that says the form repeats the email, not that a login exists. **Missing birth date or sex (amends M4-D8):** a person matched by CPF gets `birthDate` and `sex` from the form only where the stored value is null (audited as `person.update`, before null and after the value); a stored value is never overwritten. Without it a guardian who later enrolls as an adult athlete would still count as a minor. **Typo in an invite not yet accepted (amends M4-D22 and M4-D24):** when the person's login is still `invited` and the stored contact email differs from the login email, the guardian and athlete invite routes change the login email to the contact email and send a fresh invite, audited as `user.update` (before and after) then `user.invite`. A login that is `active` or `inactive` is never changed here (409 `has_login`); a contact email that is another login's is 409 `email_conflict`. **Form limit (amends M4-D2):** 30 submissions per hour per IP; the honeypot, upload caps and size limits stay. |

## 4. Users, screens and permissions

### 4.1 The public form (`/inscricao`)

Steps, one screen each at 360 px: **Atleta** (name, CPF, RG optional, birth date, sex, phone,
email optional — used for the athlete's own login), **Endereço** (CEP typed, street, number,
complement, district, city, state), **Escola** (name, grade), **Saúde** (blood type, allergies,
medical notes, emergency contact name and phone), **Responsáveis** (required and at least one when
the athlete is a minor; up to three: name, CPF, relationship, phone, email optional),
**Modalidades e tamanhos** (modalities of interest, shirt, shorts, shoe size), **Socioeconômico**
(family income range, household size, school type, social program; all optional),
**Consentimentos** (image use yes/no; data processing, required, with a link to the privacy terms
or, until M9, the foundation's contact), **Documentos** (optional; the enrollment document types, up to 6 files, PDF, JPEG, PNG or WEBP, 10 MB each), **Revisão**. Success shows the protocol.

### 4.2 Permission matrix (policies in `packages/shared/src/permissions/policies/`)

"Self" = the athlete's own login; "guardian" = a linked guardian's login. Admin holds every action.

| Action | Management | Self | Guardian | Coach (M4) |
| --- | --- | --- | --- | --- |
| `catalogs.read` (any session) / `catalogs.manage` | read, manage | read | read | read |
| `enrollments.list`, `.read`, `.update`, `.review` | yes | — | — | — |
| `athletes.list` | yes | — | — | — |
| `athletes.read`, `.update`, `.updatePhoto` | yes | yes | yes | — |
| `athletes.updateLocked` (CPF, birth date) | yes | — | — | — |
| `athletes.updateContactEmail` (M4-D23) | yes | yes | — | — |
| `athletes.grantImageConsent` (M4-D23) | yes | adult only | yes | — |
| `athletes.manageSport` (level, modalities, status) | yes | — | — | — |
| `athletes.readHistory` | yes | — | — | — |
| `athletes.invite` (M4-D24; the API refuses a minor) | yes | — | — | — |
| `athleteHealth.read`, `.update` | yes | yes | yes | — (M5: read for their groups) |
| `athleteSocioeconomic.read`, `.update` | yes | yes | yes | never |
| `guardians.read` | yes | yes | yes | — |
| `guardians.manage`, `.invite` | yes | — | — | — |
| `documents.read`, `.upload` | yes | yes | yes | — |
| `documents.review` | yes | — | — | — |

An athlete-scoped action is allowed for "self" and "guardian" only on their own athlete ids
(`actor.derived`). Reads of an athlete the actor can't see answer 404, not 403.

### 4.3 Screens

| Who | Screens in M4 |
| --- | --- |
| Anyone | `/inscricao` |
| Management, admin | "Inscrições" (`/inscricoes`, `/inscricoes/:id`), "Atletas" (`/atletas`, `/atletas/:id` with tabs Dados, Esporte, Saúde, Socioeconômico, Responsáveis, Documentos, Histórico), "Documentos" (`/documentos`, review queue), "Configurações" (`/configuracoes`) |
| Athlete, guardian | Context switcher in the app shell; "Minha área" (`/minha-area/:athleteId`): the same profile tabs they may see, and the documents folder |

Lists are cards on mobile and a table from `sm` up (DEV-110 feedback). Every tab and nav item is
shown only when `can()` allows.

### 4.4 Default seed (idempotent; never overwrites an edited row)

- Categories (CBAt; editable): Iniciação ≤ 11, Sub-14 12–13, Sub-16 14–15, Sub-18 16–17, Sub-20
  18–19, Sub-23 20–22, Adulto ≥ 23.
- Technical levels: Iniciante, Intermediário, Avançado, Alto Rendimento.
- Modalities: Corrida → Velocidade, Meio-fundo, Fundo, Barreiras; Campo → Saltos, Arremessos.
- Document types (placeholders "a confirmar com a fundação"): Documento de identidade do atleta
  (enrollment), Comprovante de residência (enrollment), Documento do responsável (enrollment,
  minors only), Atestado médico (competition, 12 months).
- No disciplines or locations seeded (M5 and M7 add the ones they need through the screens).

## 5. API surface

All under `/api`, shared error shape (M3-D15), every status declared. "Session" = valid cookie.

**Catalogs** (`catalogs` module): `GET /catalogs/{categories|technical-levels|modalities|disciplines|document-types|locations}`
(session; inactive ones with `?includeInactive=true` for management), `POST` the same path,
`PATCH …/:id`, `POST …/:id/deactivate`, `POST …/:id/reactivate` (management, admin). Category
range edits need `confirm: true` (409 `confirmation_required` with the affected count).

**Enrollment** (`enrollments` module):

| Method + path | Who | Does |
| --- | --- | --- |
| `GET /public/enrollment-options` | Public | Active modalities as a tree |
| `POST /public/enrollments` | Public, rate-limited | `multipart`: `snapshot` (JSON) and up to 6 `documents` files (M4-D3) → 201 `{ protocol }` |
| `GET /enrollments` | Management | Status filter, search, paging, `possibleDuplicate` |
| `GET /enrollments/:id` | Management | Full snapshot and review data |
| `GET /enrollments/:id/files/:fileId` | Management | Enrollment document (M4-D3) |
| `PATCH /enrollments/:id` | Management | Replace the snapshot (`pending`, `in_review`) |
| `POST /enrollments/:id/start-review` | Management | `pending` → `in_review` |
| `POST /enrollments/:id/reject` | Management | Reason required |
| `GET /enrollments/:id/approval-preview` | Management | Matches, differences, login outcomes (incl. `email_unverified`, M4-D22), blocking problems |
| `POST /enrollments/:id/approve` | Management | The approval transaction (M4-7) |

**Athletes and guardians** (`athletes` module): `GET /athletes`; `GET` / `PATCH /athletes/:id`;
`PUT /athletes/:id/level`; `POST /athletes/:id/modalities`;
`POST /athletes/:id/modalities/:modalityId/end`; `PUT /athletes/:id/status`;
`GET /athletes/:id/history`; `GET` / `PUT /athletes/:id/health`;
`GET` / `PUT /athletes/:id/socioeconomic`; `GET` / `PUT /athletes/:id/photo`;
`GET` / `POST /athletes/:id/guardians`; `PATCH` / `DELETE /athletes/:id/guardians/:personId`;
`POST /athletes/:id/guardians/:personId/invite`; `POST /athletes/:id/invite` (adult athlete's
own login, M4-D24).

Guardians in detail (M4-12). The list returns name, relationship, primary flag, phone, contact
email and login status (`none`, `invited`, `active`, `inactive`), primary first, no CPF; read by
the athlete, linked guardians, management and admin, 404 to anyone else. Writes and invites are
management and admin only; anyone else gets 403 for every athlete id. `POST` matches the guardian
by CPF (an existing person is linked as stored, M4-D8; otherwise a person is created from the
body), answers 201 `{ match, guardian }`, 400 `self_guardian` for the athlete's own CPF and 409
`already_linked`. `isPrimary: true` (on `POST` or `PATCH`) clears the previous primary in the same
transaction. `PATCH` also corrects the guardian's `contactEmail` and `phone` (M4-D26). `DELETE` answers 409 `last_guardian` when a minor (M4-D10) would be left with none;
removing the primary leaves no one primary. Every write locks the athlete's row, so concurrent
"set primary" or unlink requests run one after the other. Both invite routes answer 200
`{ loginStatus: 'invited', email, resent }` and refuse as M4-D24 says. Audit: `guardian.link`,
`guardian.update`, `guardian.unlink`, `person.update` (contact data), `user.invite`.

**Documents** (`documents` module): `GET` / `POST /athletes/:id/documents`;
`GET /documents/:id/file`; `GET /documents/review-queue`; `POST /documents/:id/approve`;
`POST /documents/:id/request-resubmission`.

**Auth** (extended): `GET /auth/me` adds `derivedRoles` and `actingFor`.

## 6. New environment variables

Declared in `apps/api/src/config/env.ts`, documented in `.env.example` and
`deploy/staging.env.example`. Missing or invalid values are reported all at once (DEV-113).

| Variable | Example | Rule |
| --- | --- | --- |
| `STORAGE_DRIVER` | `r2` | `r2` or `local`; default `local`; `local` refused in staging and production |
| `LOCAL_STORAGE_DIR` | `.data/files` | Used by `local`; git-ignored |
| `R2_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` | Required with `r2` |
| `R2_ACCESS_KEY_ID` | — | Required with `r2`. Secret: never logged |
| `R2_SECRET_ACCESS_KEY` | — | Required with `r2`. Secret: never logged |
| `R2_FILES_BUCKET` | `escolinha-staging-files` | Required with `r2` (bucket created in M1) |

**Mateus sets them on the VPS before promoting M4** (M4-20), with an R2 token scoped to that one
bucket. Guide: `docs/operations/staging-files.md`, written by M4-4.

## 7. Tasks, order and interfaces

Each task is one Linear issue, one branch (the issue ID), one PR into `dev`. Issue IDs in §9.

### Phase A — foundations

**M4-1 · Schema.** Every M4 table and enum per the DBML in one migration; `people.photo_file_id`
foreign key; sequences for protocol and registration number; partial unique indexes (one primary
guardian; one open modality row per athlete and modality); DBML v0.6. Schema-only PR, merged
first. No other M4 task changes the schema: if one needs to, it stops and asks. Produces: table
exports in `apps/api/src/db/schema/`.

**M4-2 · Shared rules.** `ageInYear`, `categoryFor`, `isMinorOn`, `enrollmentFormSchema`,
`formatProtocol`, `formatRegistration`, pt-BR labels for the new enums. Parallel with M4-1.
Produces: those exports from `@escolinha/shared`.

**M4-3 · Permissions and derived roles.** The §4.2 policies, relationship rule, `actor.derived`
loaded per request, `/auth/me` with `derivedRoles` and `actingFor`. Updates `permissions-rbac`.
Produces: the action names in §4.2; `actingFor` in the client.

**M4-4 · File storage.** `StorageDriver` (`r2`, `local`), `storeUpload(tx, file, { kind,
uploadedBy })`, `sendFile(reply, fileId)`, env (§6), `docs/operations/staging-files.md`. `uploadedBy`
may be empty only for `kind: enrollment_document` (M4-D3). No route of its own. Produces:
`storeUpload`, `sendFile`. _Since DEV-359, `storeUpload` takes only the kinds stored as received;
photos go through `prepareUpload`, outside the transaction, and `storePrepared(tx, …)`._

### Phase B — catalogs and enrollment

**M4-5 · Catalogs API and seed.** §5 Catalogs, two-level modalities, category range confirmation
and overlap check, audit, idempotent seed (§4.4). Produces: catalog routes in the client.

**M4-6 · Public enrollment and queue API.** Public options and multipart submission with documents
(M4-D1, D2, D3, D12, D13), queue routes, snapshot edits, file download for management, start review,
reject. Security checklist applies (anonymous upload surface). Produces: `enrollments` module and routes.

**M4-7 · Approval.** Preview and the approval transaction (M4-D8, D9, D10), concurrency-safe,
fully audited. Reuses the M3 invite path (create invited user + `createUserToken` + `queueEmail`).
Moves the enrollment's documents into the athlete's folder as version 1 in the same transaction (M4-D3).
Produces: `approve` and `approval-preview` routes.

**M4-8 · Panel public form.** `/inscricao` per §4.1. Produces: form section components that M4-9
reuses for editing.

**M4-9 · Panel enrollment queue.** `/inscricoes`, detail with the submitted files, edit, preview,
approve, reject.

**M4-18 · Panel "Configurações".** The six catalog screens. Can start as soon as M4-5 merges.

### Phase C — athletes

**M4-10 · Athlete profile API.** List with filters, profile read and personal update, locked
fields, level, modalities, status, history. Produces: `athletes` module.

**M4-11 · Sensitive data API.** Health, socioeconomic and photo routes (M4-D15).

**M4-12 · Guardians API.** Link, edit, unlink, invite (M4-D8, D9, D10).

**M4-13 · Panel athletes.** `/atletas` and the profile with Dados, Esporte, Histórico; the profile
component takes an athlete id so M4-15 reuses it.

**M4-14 · Panel sensitive tabs.** Saúde, Socioeconômico, photo, Responsáveis.

**M4-15 · Context switcher and "Minha área".** Switcher in the shell, `/minha-area/:athleteId`.

### Phase D — documents

**M4-16 · Documents API.** Folder, versioned upload, download, review queue, approve, request
resubmission with email (M4-D20).

**M4-17 · Panel documents.** Folder tab (also in "Minha área") and `/documentos`.

### Phase E — proof and rollout

**M4-19 · E2E.** Enrollment with a document → approval → the document is in the folder → guardian's
first login → first document → approved; coach kept out.

**M4-20 · Staging (Mateus).** R2 token and variables, local image builds, promote, the whole flow
on a real phone.

**DEV-92 · Barlow fonts** (existing issue). Frontend only, any time; the strict CSP already allows
self-hosted fonts.

### Dependency map

| Task | Blocked by |
| --- | --- |
| M4-1, M4-2, DEV-92 | — (spec merged) |
| M4-3, M4-4 | M4-1 |
| M4-5 | M4-1, M4-3 |
| M4-6 | M4-2, M4-3, M4-5 |
| M4-7 | M4-6 |
| M4-8 | M4-2, M4-6 |
| M4-9 | M4-7, M4-8 |
| M4-10 | M4-3, M4-5 |
| M4-11 | M4-4, M4-10 |
| M4-12 | M4-10 |
| M4-13 | M4-10 |
| M4-14 | M4-11, M4-12, M4-13 |
| M4-15 | M4-3, M4-13 |
| M4-16 | M4-4, M4-10 |
| M4-17 | M4-13, M4-16 |
| M4-18 | M4-5 |
| M4-19 | M4-9, M4-15, M4-17 |
| M4-20 | M4-19 and the milestone review fixes |

## 8. Execution and agents

The orchestrator session reads this spec and the Linear issues, and runs the work with subagents,
one issue per subagent, as in M3.

- **Subagents.** Backend issues (`api`, `db`, `contracts` labels): `backend-implementer`, limited to
  `apps/api`, `packages/shared`, the schema and the contract. Frontend issues (`web` label):
  `frontend-implementer`, limited to `apps/web`, `apps/site`, `packages/design-tokens`. M4-19 (E2E)
  runs in the orchestrator's own session or a general subagent (it touches `e2e/` and CI).
  M4-20 is Mateus's.
- **Model per issue:** the issue's "Recommended model" (Opus for M4-3, 4, 6, 7, 10, 11, 12, 16;
  Sonnet for the rest; Haiku for M4-20). `task-intake` warns on a mismatch and continues.
- **Lanes.** At most **one backend and one frontend subagent at a time**, on disjoint files.
  Backend issues share `app.ts` and the generated client, so they run one after another (except
  M4-1 with M4-2, and M4-3 with M4-4, which touch different files and, for M4-4, no routes).
  Frontend issues start only after the contract they use is merged. Suggested order:
  - Backend: M4-1 ‖ M4-2 → M4-3 ‖ M4-4 → M4-5 → M4-6 → M4-7 → M4-10 → M4-11 → M4-12 → M4-16.
  - Frontend: DEV-92 → M4-18 (after M4-5) → M4-8 (after M4-6) → M4-9 (after M4-7) → M4-13 (after
    M4-10) → M4-14 → M4-15 → M4-17 (after M4-16).
  - Then M4-19, the milestone review, its fixes, and M4-20.
- **Rules for every subagent** (from `AGENTS.md` and the M3 practice): start with `task-intake`;
  tests first, and the PR body pastes the failing run before the fix; branch = issue ID; PR title
  starts with `[DEV-NN]`; PR into `dev`; never merge; no AI attribution; no `eslint-disable`,
  `ts-ignore`, skipped test or CI change to get green; one `--watch` per agent and batched `gh`
  calls; generated client never merged by hand (rebase, regenerate, commit).
- **Security issues** (label `security`): load `security-checklist` and run
  `securitymaxxing:diff` before opening the PR.
- **Reviews.** Claude (tech lead) reviews every PR with Mateus before he merges: diff, local runs,
  mutation checks on the critical lines, and a real-browser check for screens and file flows.
- **Milestone close:** one fresh review by the `reviewer` subagent (Opus) over the whole M4 range,
  with `review-checklist` and the anti-goals in §2. Findings become issues in M4; Mateus merges
  the fixes, then does M4-20.

## 9. Issues

This spec lands with **DEV-118**; every Phase A issue waits for it.

| Task | Issue | Model | Labels |
| --- | --- | --- | --- |
| M4-1 | DEV-119 | Sonnet | db, security |
| M4-2 | DEV-120 | Sonnet | contracts |
| M4-3 | DEV-121 | Opus | api, security |
| M4-4 | DEV-122 | Opus | api, security |
| M4-5 | DEV-123 | Sonnet | api |
| M4-6 | DEV-124 | Opus | api, security |
| M4-7 | DEV-127 | Opus | api, security |
| M4-8 | DEV-128 | Sonnet | web |
| M4-9 | DEV-133 | Sonnet | web |
| M4-10 | DEV-125 | Opus | api, security |
| M4-11 | DEV-129 | Opus | api, security |
| M4-12 | DEV-130 | Opus | api, security |
| M4-13 | DEV-131 | Sonnet | web |
| M4-14 | DEV-134 | Sonnet | web |
| M4-15 | DEV-135 | Sonnet | web |
| M4-16 | DEV-132 | Opus | api, security |
| M4-17 | DEV-136 | Sonnet | web |
| M4-18 | DEV-126 | Sonnet | web |
| M4-19 | DEV-137 | Sonnet | web |
| M4-20 | DEV-138 | Haiku | infra, needs-human |
| Fonts | DEV-92 | Sonnet | web |

## 10. Definition of done

- Every route in §5 has integration tests, including 401, 403/404 and "database unchanged"
  denied cases; each new policy has matrix unit tests (§4.2).
- No anti-goal in §2 is violated (the milestone review checks each one).
- CI green; `pnpm api:check` clean; E2E M4-19 passes on mobile and desktop.
- On staging (M4-20): an enrollment sent from a phone, approved, the guardian's invite accepted,
  a document uploaded to R2, reviewed and downloaded, with the CSP console clean.
- System spec updated after approval: decision-log entries for M4-D1, M4-D2 and M4-D4; §11 open
  item "captcha" closed; DBML v0.6.

## 11. Left to the builder

Component layout within `brand-guidelines` and `web-feature-structure`; exact pt-BR copy within
`ui-language-ptbr`; index names; page sizes (default 25); how the multipart stream is wired into
Fastify; the honeypot field's name; the order of tabs on the profile.

## 12. Waiting for Mateus

**Approved by Mateus:** M4-D1 (form at `/inscricao`, copy-link button for staff), M4-D2 (no captcha
until spam appears), M4-D4 (files streamed through the API), M4-D11 (no email on rejection).

**Approved by Mateus:** M4-D3 (documents in the public form), before the client confirmed it. To
confirm with the client afterwards; if the client says no, M4-D3 changes and the form step is removed.

**Linear changes:**

- DEV-92: `agent-ready` label and priority High. Approved; applied.
- M4 target date: keep the date in the planning as it is. Mateus has not asked for a change, so
  the milestone and following milestones keep their dates.
- M4 milestone description (add "file uploads (R2), context switcher, derived roles" and
  "locations"): not applied yet. Needs an explicit yes.

**Client open items that M4 works around** (placeholders, editable later): the document list,
the prefecture's socioeconomic model, the privacy terms text linked from the form.

## 13. Amendments from M8

Amended by M8 (approved 2026-12-09). The full rules are in
[`2026-12-09-m8-community-and-inventory-design.md`](2026-12-09-m8-community-and-inventory-design.md),
section 7.3. The decisions above are not rewritten; read them together with this note:

- **Catalogs framework:** adds one catalog slug, `inventory-categories` (M8-D22), with the same routes and lifecycle as the existing catalogs.

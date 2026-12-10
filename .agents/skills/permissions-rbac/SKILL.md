---
name: permissions-rbac
description: Use when a route or screen reads or changes protected data: stored and derived roles, can(), module policies, relationship rules, locked fields, sensitive data tiers and the mandatory denied-access test.
---

# Permissions (RBAC + relationship rules)

Source: system spec §3.2–3.4 (`docs/superpowers/specs/2026-11-12-escolinha-jp-system-design.md`).

## Where the code is

| What                                                          | Path (`packages/shared/src/permissions/`)                   |
| ------------------------------------------------------------- | ----------------------------------------------------------- |
| `StoredRole`, `DerivedRole`, `Actor`, `hasRole` (rules only)  | `types.ts`                                                  |
| Athlete rules; coach, group, assignment rules (M5)            | `athlete-access.ts`, `coach-access.ts`                      |
| Roll call, justification, report, event and feed refs (M6–M8) | `attendance-access.ts`, `event-access.ts`, `feed-access.ts` |
| `definePolicy`                                                | `define-policy.ts`                                          |
| One module's rules                                            | `policies/<module>.ts`                                      |
| The list of policies, one export line per module (M3-D14)     | `registry.ts`                                               |
| `can()`, the `Action` type                                    | `can.ts`                                                    |
| Matrix tests, one row per role × action                       | `policies/<module>.test.ts`                                 |

Import `can`, `definePolicy`, `Actor`, the `*Ref` types, `justificationSubmitOutcome` and
`rsvpAnswersAs` from `@escolinha/shared`.

## The one rule

**The API is the authority.** Every route that is not explicitly public checks permission on the
server, in the service layer. The panel hides what `can()` refuses only as a convenience (a
hidden button is never a permission check) and still handles a 403 with a pt-BR message.

## Roles

- **Stored roles** (`user_roles`): `admin`, `management`, `coach`. A user can hold several.
- **Derived roles**, never assigned by hand: `athlete` (the user's person has an athlete record)
  and `guardian` (the person has guardian links). What each does: system spec §3.2, M4 spec §4.2.

One person has one login. A mother who is also an athlete switches context ("Minha área / Área da
Maria"); the server still checks every request against the athlete it targets.

## How a check is written

- One policy function: `can(actor, action, resource)`, in `packages/shared`, so the API and the
  panel evaluate the same rules. Actions are `<module>.<rule>` (`users.list`,
  `sessions.revoke`); the type system rejects unknown actions and a missing or wrong resource.
- **Deny by default.** No actor, an action no policy declares, or a rule returning anything but
  `true` answers `false`.
- Rules are a **matrix** (role × resource × action) plus **relationship rules**: an athlete on
  themself, a guardian on linked athletes, a coach on trainings they own, assignments they manage
  and athletes they coach (below), management and admin on everything in their scope.
- **Each module owns its policy file**, `packages/shared/src/permissions/policies/<module>.ts`,
  registered by one export line in `registry.ts`. Never add a module's rules to another module's
  file. Policies check roles with `hasRole`; services and screens only ever call `can()`.
- A rule decides from the actor and the resource it is given, nothing else. A guard that needs a
  database query (M3-D13's "last active admin") lives in the service, after `can()`.
- The service calls `can()` **before** reading or writing, with the loaded resource, so the check
  sees the real owner and links. Checking only the ID from the URL is an IDOR bug.
- Denied → 403. No session → 401. When even the existence of the resource is private (another
  family's athlete), answer 404.

A rule with a resource makes `can()` require it: the service loads the row, then calls
`can(actor, 'sessions.revoke', { userId: session.userId })` (denied or unknown: 404). A rule with
none (`users.list: isAdmin`) is `can(actor, 'users.list')`; the panel's same call hides the menu.

## Derived roles: how `actor.derived` is filled

The auth plugin loads them on **every request** (M4-D6) from `athletes.person_id` and
`athlete_guardians.guardian_person_id`, active and inactive athletes alike. Nothing is cached and
the API keeps no "current context": every athlete route checks the athlete id it is given.
`GET /auth/me` adds `derivedRoles` and `actingFor` (self first, then by name) for the context
switcher, plus `coachId` and `coachedAthleteCount`. Rules read `actor.derived`, never those.

## The coach rules (M5)

- **Coached athletes (M5-D1).** `actor.derived.coachedAthleteIds`, one query per request for
  `coach` users only: open memberships in active groups they coach, plus individual assignments
  they created dated today or later (Rio Verde); never an `inactive` athlete (`on_leave` counts).
  Never sent to the panel (`/auth/me` sends the count), which gets `can()` flags instead
  (`AssignmentDetail.canUpdate`, `.canDelete`, `personalized.canOpen`). Read only: `athletes`,
  `athleteHealth`, `guardians`, `athleteWeek`; socioeconomic, documents and history never.
- **Every coach rule checks the stored role first** (`isCoach`). An ex-coach keeps the `coaches`
  row and old `group_coaches` rows (M5-D4) and gets nothing from them.
- **Coach rows are by user id.** Services load groups with `coaches: [{ userId, role }]` and
  trainings with `ownerUserId` (`coaches.user_id`). Granting `coach` creates the `coaches` row in
  the same transaction (`grantRoles` in `users.service.ts`, M5-D21).
- **Assignment managers (M5-D8 + DEV-184)**, `managesAssignment`: staff; for a group target its
  current coaches; for an athlete target its creator and every coach who coaches the athlete
  today (so creating one makes a coach manage the athlete's others). Owning the training gives
  nothing. They read answers and post in threads (`feedback.read`, `feedbackComments.*`).
- `trainings.create`, `.duplicate`, `assignments.customize`: `coach` role even for staff (M5-D5, D10).

## Attendance (M6) and events, competitions, marks (M7)

Every action, its ref and who holds it: [`milestone-policies.md`](milestone-policies.md). Read it
before touching attendance, events, participations, travel authorizations, results or marks. The
rules that matter most:

- Event staff (`isEventStaff`) = management, admin and **any** coach; "coach of the athlete"
  (M5-D1) is narrower and governs personal marks, mark reviews, records, CBAt data and the agenda.
- An `exclusive` event exists for a family only through a participation of their athlete (404).
- Coaches never get the checklist, travel authorizations or the SUS card number. Only a linked
  guardian or management uploads an authorization, never the athlete.
- Family edits only `enteredAs = family` rows. Time windows are 409s in the service, not rules.
- Refs must be whole: a missing id, list, `access` or `enteredAs` denies everyone, admin included.

## Community and inventory (M8 spec §4.1)

- **Feed (`feed-access.ts`)**: `posts` (`list`, `read`, `highlights`, `unreadCount`, `markSeen`, `create`, `update`, `delete`, `pin`, `makePublic`, `closeComments`, `closePoll`), `postImages` (`upload`, `remove`, `read`), `postLikes.set`, `postComments` (`read`, `create`, `update`, `delete`), `pollVotes` (`cast`, `readResults`, `readVoters`).
- Audience uses `postReaches` (M8-D8): deleted posts deny everyone; `ActorFeedScope` passes `athleteGroupIds`, `coachedGroupIds`, active athlete subsets (intersected with `actor.derived`; missing lists fail closed as `[]`) and `personDeleted`.
- Coaches publish, edit (`nextTargets ?? targets`) and manage images on own posts only inside M8-D3 (own groups/athletes; no `everyone`, `role`, `pin`, `makePublic`). `pollVotes.cast` uses `canVote` (no management/admin-only). `pollVotes.readVoters`: staff and coach author only, **never** family.
- **Inventory (M8-D20)**: `inventoryCategories.*`, `inventoryItems.*`, `inventoryVariants.*`, `stockMovements` (`record`, `list`), `loans` (`create`, `return`, `markLost`, `list`), `inventory.lowStock`: staff only (**never** coaches/family). `athleteLoans.read` (`AthleteRef`): staff and family (**never** coaches or another family).

## Worked example: a relationship rule (athletes)

Athlete-scoped rules take `AthleteRef` (`{ athleteId }` of the loaded athlete) via `athlete-access.ts`:

```ts
export const staffOrFamilyOfAthlete: Rule<AthleteRef> = (actor, resource) => {
  const athleteId = athleteIdOf(resource); // null for a missing or empty id: deny, admin included
  if (athleteId === null) return false;
  return isStaff(actor) || isSelf(actor, athleteId) || isLinkedGuardian(actor, athleteId);
};
// Service: another family's athlete answers 404, not 403.
const athlete = await athletesRepository.findById(tx, athleteId);
if (!athlete || !can(actor, 'athletes.read', { athleteId: athlete.id })) throw notFound();
```

Roles add up: a coach who is also a linked guardian has guardian rights on that child and coach reads on coached athletes. Matrix tests use `testing/matrix-actors.ts`, `testing/m5-resources.ts`, `testing/m7-resources.ts` and `testing/m8-resources.ts`.

## The tier rule: one action per tier

Health and socioeconomic data are **separate policies and actions** (`athleteHealth.*`,
`athleteSocioeconomic.*`), each with its own route and response schema (M4-D15). `athletes.read`
never implies a tier, and the profile response holds no tier field. Socioeconomic is **never**
for coaches; health is read only for the athletes they coach. A new tier gets its own policy.

## Adding a module's policy

1. Create `policies/<module>.ts` exporting `<module>Policy = definePolicy('<module>', { ... })`.
   The module name is the resource (`users`, `audit-logs`, `athleteHealth`) and contains no
   dot; the file name is its kebab-case form (`policies/athlete-health.ts`).
2. Add its export line to `registry.ts`.
3. Write `policies/<module>.test.ts` first: every role (admin, management, coach, athlete self,
   guardian of, no role) × every action, plus each relationship rule's wrong-owner case (another
   athlete, guardian of another athlete).

## Locked fields

Once registered, `cpf` and `birth_date` are editable only by admin and management. `birth_date`
drives the competition category, which is computed, never stored.

M4-D23, also 403 `locked_field`: `contactEmail` is locked for guardians
(`athletes.updateContactEmail`), and `imageConsent: true` from a minor about themself is refused
(`athletes.grantImageConsent`; the resource carries `minor`, computed from stored data). Sending a
locked field at all counts, so the panel leaves it out of the body when `can()` says no and never
sends the stored value.

## Sensitive data tiers

| Data                                          | Who sees                                                                                | Who edits                                                         |
| --------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Socioeconomic                                 | The athlete, linked guardians, management, admin. **Never coaches.**                    | The athlete, linked guardians, management, admin                  |
| Health (blood type, allergies, medical notes) | The athlete, linked guardians, coaches who coach the athlete (M5-D1), management, admin | The athlete, linked guardians, management, admin                  |
| Documents                                     | The athlete, linked guardians, management, admin                                        | Upload: athlete, guardians, management. Review: management, admin |

Enforce tiers twice: the service refuses the action, and the response schema for that audience
doesn't contain the fields at all (see `api-route-and-contract`). A response a coach can get is a
`z.discriminatedUnion('view', …)` of separate `full` and `coach` schemas (DEV-156).

## Audit

Changes to athlete and person data, guardian links, documents, roles, attendance edits and
enrollment decisions write an `audit_logs` entry from the service: actor, action, entity, entity
id, before/after diff, IP, time. Health and socioeconomic fields are logged as "fields changed"
**without values**. The table is append-only.

## Tests: mandatory

**Every protected route has a denied-access integration test**: no session → 401; a role without
access → 403 (or 404) **and the database is unchanged**; the wrong owner (a guardian of another
athlete, a coach of another group, another athlete); tiers: a coach gets no socioeconomic field.

## Checklist

- [ ] Route is public on purpose, or its service function calls `can()` first
- [ ] Check uses the loaded resource, not just the ID
- [ ] Tier fields absent from the response schema for roles that must not see them
- [ ] Locked fields respected
- [ ] Audit entry written for audited entities, without sensitive values
- [ ] Denied-access tests: 401, 403/404, wrong owner, database unchanged

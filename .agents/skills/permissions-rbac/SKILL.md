---
name: permissions-rbac
description: Use when a route or screen reads or changes protected data: stored and derived roles, can(), module policies, relationship rules, locked fields, sensitive data tiers and the mandatory denied-access test.
---

# Permissions (RBAC + relationship rules)

Source: system spec §3.2–3.4 (`docs/superpowers/specs/2026-11-12-escolinha-jp-system-design.md`).

## Where the code is

| What                                                         | Path (`packages/shared/src/permissions/`) |
| ------------------------------------------------------------ | ----------------------------------------- |
| `StoredRole`, `DerivedRole`, `Actor`, `hasRole` (rules only) | `types.ts`                                |
| `definePolicy`                                               | `define-policy.ts`                        |
| One module's rules                                           | `policies/<module>.ts`                    |
| The list of policies, one export line per module (M3-D14)    | `registry.ts`                             |
| `can()`, the `Action` type                                   | `can.ts`                                  |
| Matrix tests, one row per role × action                      | `policies/<module>.test.ts`               |

Import from `@escolinha/shared`: `can`, `definePolicy`, `Actor`, `StoredRole`, `DerivedRole`,
`STORED_ROLES`. Don't build a second mechanism.

## The one rule

**The API is the authority.** Every route that is not explicitly public checks permission on the
server, in the service layer. The front end hides buttons and screens only as a convenience; a
hidden button is never a permission check.

## Roles

- **Stored roles** (`user_roles`): `admin`, `management`, `coach`. A user can hold several.
- **Derived roles**, never assigned by hand: `athlete` (the user's person has an athlete record)
  and `guardian` (the person has guardian links).

What each role can do: system spec §3.2; M4's action matrix: M4 spec §4.2.

One person has one login. A mother who is also an athlete switches context ("Minha área / Área da
Maria"); the server still checks every request against the athlete it targets.

## How a check is written

- One policy function: `can(actor, action, resource)`, in `packages/shared`, so the API and the
  panel evaluate the same rules. Actions are `<module>.<rule>` (`users.list`,
  `sessions.revoke`); the type system rejects unknown actions and a missing or wrong resource.
- **Deny by default.** No actor, an action no policy declares, or a rule returning anything but
  `true` answers `false`.
- Rules are a **matrix** (role × resource × action) plus **relationship rules**:
  - an athlete acts on themselves;
  - a guardian acts on athletes they are linked to;
  - a coach acts on trainings, assignments and sessions they own or coach, and on athletes in
    their groups;
  - management and admin act on everything in their scope.
- **Each module owns its policy file**, `packages/shared/src/permissions/policies/<module>.ts`,
  registered by one export line in `registry.ts`. Never add a module's rules to another module's
  file. Policies check roles with `hasRole`; services and screens only ever call `can()`.
- A rule decides from the actor and the resource it is given, nothing else. A guard that needs a
  database query (M3-D13's "last active admin") lives in the service, after `can()`.
- The service calls `can()` **before** reading or writing, with the loaded resource, so the check
  sees the real owner and links. Checking only the ID from the URL is an IDOR bug.
- Denied → 403. No session → 401. When even the existence of the resource is private (another
  family's athlete), answer 404.

## Worked example: own sessions

The policy (`policies/sessions.ts`). The resource type is the second parameter; `can()` then
requires it:

```ts
import { definePolicy } from '../define-policy.js';
import type { Actor } from '../types.js';

interface SessionOwner {
  userId: string; // from the loaded session row, never from the URL
}

const isOwn = (actor: Actor, owner: SessionOwner) =>
  typeof owner?.userId === 'string' && owner.userId !== '' && owner.userId === actor.userId;

export const sessionsPolicy = definePolicy('sessions', { list: isOwn, revoke: isOwn });
```

Registered in `registry.ts` with one line (`export { sessionsPolicy } from
'./policies/sessions.js';`). The service loads the session row first, then calls
`can(actor, 'sessions.revoke', { userId: session.userId })`; denied or unknown answers 404.

A rule with no resource (`users.list: isAdmin`) is called as `can(actor, 'users.list')`. In the
panel the same call hides the "Usuários" menu item.

## Derived roles: how `actor.derived` is filled

The auth plugin loads them on **every request** (M4-D6) from `athletes.person_id` and
`athlete_guardians.guardian_person_id`, active and inactive athletes alike. Nothing is cached and
the API keeps no "current context": every athlete route checks the athlete id it is given.
`GET /auth/me` adds `derivedRoles` and `actingFor` (`{ athleteId, fullName, relation }`, self
first, then by name) for the context switcher. Rules read `actor.derived`, never those lists.

## Worked example: a relationship rule (athletes)

Athlete-scoped rules take an `AthleteRef` (`{ athleteId }` of the **loaded** athlete) and reuse
`permissions/athlete-access.ts`, so every module applies the same rule:

```ts
export const staffOrFamilyOfAthlete: Rule<AthleteRef> = (actor, resource) => {
  const athleteId = athleteIdOf(resource); // null for a missing or empty id: deny, admin included
  if (athleteId === null) return false;
  return isStaff(actor) || isSelf(actor, athleteId) || isLinkedGuardian(actor, athleteId);
};

export const athletesPolicy = definePolicy('athletes', {
  list: isStaff, // the whole list: no resource
  read: staffOrFamilyOfAthlete,
  updateLocked: staffOnAthlete, // staff only, still on a loaded athlete
});

// The service: another family's athlete answers 404, not 403.
const athlete = await athletesRepository.findById(tx, athleteId);
if (!athlete || !can(actor, 'athletes.read', { athleteId: athlete.id })) throw notFound();
```

Roles add up: a coach who is also a linked guardian has the guardian's rights on that child and
nothing more. Coaches get no athlete access from their role in M4 (M4-D7); M5 adds a group rule.

Matrix tests use `permissions/testing/matrix-actors.ts`: one actor per role, including another
athlete and a guardian of another athlete, each against `athlete-1`, expanded by
`matrixRows({ 'athletes.read': STAFF_AND_FAMILY, ... })` into one row per role × action.

## The tier rule: one action per tier

Health and socioeconomic data are **separate policies and actions** (`athleteHealth.*`,
`athleteSocioeconomic.*`), each with its own route and response schema (M4-D15). `athletes.read`
never implies a tier, and the profile response holds no tier field. Socioeconomic is **never**
for coaches; health gains a coach rule for their groups in M5. A new tier gets its own policy.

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

| Data                                          | Who sees                                                                                    | Who edits                                                         |
| --------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Socioeconomic                                 | The athlete, linked guardians, management, admin. **Never coaches.**                        | The athlete, linked guardians, management, admin                  |
| Health (blood type, allergies, medical notes) | The athlete, linked guardians, coaches of the athlete's groups/trainings, management, admin | The athlete, linked guardians, management, admin                  |
| Documents                                     | The athlete, linked guardians, management, admin                                            | Upload: athlete, guardians, management. Review: management, admin |

Enforce tiers twice: the service refuses the action, and the response schema for that audience
doesn't contain the fields at all (see `api-route-and-contract`). A coach's athlete view uses a
schema with no socioeconomic fields.

## Audit

Changes to athlete and person data, guardian links, documents, roles, attendance edits and
enrollment decisions write an `audit_logs` entry from the service: actor, action, entity, entity
id, before/after diff, IP, time. Health and socioeconomic fields are logged as "fields changed"
**without values**. The table is append-only.

## Tests: mandatory

**Every protected route has a denied-access integration test.** For each route:

- no session → 401;
- a role that must not have access → 403 (or 404), **and the database is unchanged**;
- for relationship rules, the "wrong owner" case: a guardian on an athlete they are not linked to,
  a coach on a group they don't coach, an athlete on another athlete;
- for tiers: a coach's response contains no socioeconomic fields.

The policy matrix itself has unit tests next to each policy
(`packages/shared/src/permissions/policies/<module>.test.ts`): one row per role × action.

## In the panel

- Hide what the user can't do with the same `can()`. Never rely on it for safety.
- Handle 403 from the API with a pt-BR message; don't assume the hidden UI prevented the call.

## Checklist

- [ ] Route is public on purpose, or its service function calls `can()` first
- [ ] Check uses the loaded resource, not just the ID
- [ ] Tier fields absent from the response schema for roles that must not see them
- [ ] Locked fields respected
- [ ] Audit entry written for audited entities, without sensitive values
- [ ] Denied-access tests: 401, 403/404, wrong owner, database unchanged

---
name: permissions-rbac
description: Use when a route or screen reads or changes protected data: stored and derived roles, can(), module policies, relationship rules, locked fields, sensitive data tiers and the mandatory denied-access test.
---

# Permissions (RBAC + relationship rules)

Source: system spec §3.2–3.4 (`docs/superpowers/specs/2026-11-12-escolinha-jp-system-design.md`).

> **Status:** the rules below are decided. The code (`can()`, the policy registry, sessions) is
> **first implemented in M3 — Identity & Access**. The M3 issue that lands it replaces this note
> with the real file paths and a worked example. Until then, don't invent an alternative mechanism:
> if your issue needs a permission check before M3 lands, stop and ask.

## The one rule

**The API is the authority.** Every route that is not explicitly public checks permission on the
server, in the service layer. The front end hides buttons and screens only as a convenience; a
hidden button is never a permission check.

## Roles

- **Stored roles** (`user_roles`): `admin`, `management`, `coach`. A user can hold several.
- **Derived roles**, never assigned by hand: `athlete` (the user's person has an athlete record)
  and `guardian` (the person has guardian links).

| Role       | Can                                                                                                        |
| ---------- | ---------------------------------------------------------------------------------------------------------- |
| Admin      | Everything, including users, roles, system settings and the audit report                                   |
| Management | Enrollments, athletes, documents, events, inventory, feed, site content, settings, socioeconomic data      |
| Coach      | Groups, trainings, roll call, feedback replies, feed posts, competition results                            |
| Athlete    | Own data, own trainings and feedback, events (RSVP), documents, justifications, feed (like, comment, vote) |
| Guardian   | Same as the athlete, for each linked athlete                                                               |

One person has one login. A mother who is also an athlete switches context ("Minha área / Área da
Maria"); the server still checks every request against the athlete it targets.

## How a check is written

- One policy function: `can(user, action, resource)`, in `packages/shared`, so the API and the
  panel evaluate the same rules.
- Rules are a **matrix** (role × resource × action) plus **relationship rules**:
  - an athlete acts on themselves;
  - a guardian acts on athletes they are linked to;
  - a coach acts on trainings, assignments and sessions they own or coach, and on athletes in
    their groups;
  - management and admin act on everything in their scope.
- **Each module owns its policy file** (`<module>.policy.ts`); a registry discovers them. Never add
  a module's rules to a shared file that every agent edits.
- The service calls `can()` **before** reading or writing, with the loaded resource, so the check
  sees the real owner and links. Checking only the ID from the URL is an IDOR bug.
- Denied → 403. No session → 401. When even the existence of the resource is private (another
  family's athlete), answer 404.

## Locked fields

Once registered, `cpf` and `birth_date` are editable only by admin and management. `birth_date`
drives the competition category, which is computed, never stored.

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

The policy matrix itself has unit tests in `packages/shared`: one row per role × resource × action.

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

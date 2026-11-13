# 0004. People, logins, roles and guardians

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

Athletes are often minors, guardians may also be athletes, and some minors have their own email. The first model had separate users, athletes and guardians, which duplicated one human into several rows and made "a parent who is also an athlete" awkward. Access rules must also be easy to audit.

## Decision

- **One human is one row in `people`** (name, CPF, birth date, contact data). CPF is unique and required for athletes and guardians. After registration, `cpf` and `birth_date` can only be changed by admin and management; the birth year drives the category.
- **`users`** is an optional login for a person: one per person, unique email, argon2id password.
- **`athletes`** holds athletic data for a person. **`athlete_guardians`** links an athlete to guardian *people*: several per athlete, all with full access, one marked primary.
- **Stored roles** (`user_roles`) are `admin`, `management` and `coach`. The roles `athlete` and `guardian` are derived from the records above and never assigned by hand.
- One login per person with a context switcher ("Minha área / Área da Maria"). A minor with an email may log in and is also managed by every linked guardian.
- Authorization is one `can(user, action, resource)` function in `packages/shared` (role matrix plus relationship rules) and is enforced by the API on every route. Sensitive data (socioeconomic, health, documents) has explicit visibility tiers, and changes are written to an append-only audit log that stores field names, not sensitive values.

## Consequences

- No duplicated identities; a guardian who is also an athlete has one login and two roles.
- Deriving roles keeps them consistent with the data but means checks always involve relationship lookups.
- Locked fields and the audit log add friction to corrections; that is intended, because they protect data quality and accountability.
- The model is documented in `docs/database/schema.dbml`. Groups, trainings and attendance are provisional and may change before M5.

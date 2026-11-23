---
name: api-module-structure
description: Use when creating or extending an API module: the file layout under apps/api/src/modules, plugin options, Drizzle schema and migrations, and where permission checks and audit calls go.
---

# API module structure

`apps/api` is Fastify 5 + Drizzle + postgres.js. Each domain area is one folder under
`apps/api/src/modules/`, holding its routes, logic, data access and tests together.

## Files in a module

```
apps/api/src/modules/<module>/
  <module>.routes.ts          HTTP only: schemas wired to handlers, status codes
  <module>.schemas.ts         Zod request/response schemas for this module's routes
  <module>.service.ts         Business rules, permission checks, audit calls, transactions
  <module>.repository.ts      Drizzle queries. The only file that touches tables
  <module>.service.test.ts    Unit tests for pure rules
  <module>.routes.int.test.ts Integration tests against a real Postgres
```

The module's permission rules are not in this folder: they live in
`packages/shared/src/permissions/policies/<module>.ts`, registered in `registry.ts`, so the panel
runs the same rules (M3-D14, see `permissions-rbac`).

Create only the files the module needs. `health` has just `health.routes.ts` and its test because
it has no rules and no tables. As soon as a route reads or writes a table, split it: the query goes
in the repository and the decision goes in the service.

File and folder names are `kebab-case`; the module name is singular or plural to match its main
resource (`athletes`, `enrollment`).

## What goes where

| Layer      | Does                                                                                             | Never does                                                     |
| ---------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Routes     | Parse input through schemas, call one service function, map the result to a status and body      | Query the database, decide permissions, contain business rules |
| Service    | Check permission first, apply rules, call repositories, write audit entries, own the transaction | Touch `request`/`reply`, build SQL                             |
| Repository | Run Drizzle queries and return plain data                                                        | Check permissions, throw HTTP errors                           |

- **Permission checks live in the service**, as the first thing a function does, so every caller
  (routes, jobs, other services) passes through them: `can(actor, '<module>.<rule>', resource)`
  from `@escolinha/shared`, with the loaded resource. A `preHandler` may reject requests with no
  session, but it is never the only guard.
- **Audit calls live in the service**, in the same transaction as the change: call
  `recordAudit(tx, { actor, action, entity, entityId, before, after, ip, sensitiveFields })` from
  `apps/api/src/modules/audit/audit.service.ts`.
- A multi-step write runs in one `db.transaction(...)` opened by the service and passed to the
  repositories.
- Pure rules with no I/O (category from birth year, mark parsing, attendance %) go in
  `packages/shared` with unit tests, so the panel can reuse them.
- A module uses another module through its **service**, never through its repository or tables.

## Dependencies

Modules receive what they need through plugin options; nothing imports a global connection.
`apps/api/src/app.ts` builds the app and registers each module:

```ts
await app.register(healthRoutes, {
  prefix: '/api',
  db,
  version: config.appVersion,
  commit: config.commit,
});
```

Add your module's registration there, passing `db` (type `Db` from `src/db/client.ts`) and only the
config values it uses. This is what lets integration tests build the app with a test database.

New environment variables are declared and validated in `apps/api/src/config/env.ts` and added to
`.env.example`. Never read `process.env` anywhere else.

Use the request logger (`request.log`), never `console.log`. Don't log personal data.

## Database schema and migrations

- One table per file in `apps/api/src/db/schema/<table>.ts`, re-exported from
  `apps/api/src/db/schema/index.ts`. Example: `foundation-settings.ts`.
- Tables and columns are `snake_case` in SQL and `camelCase` in TypeScript. English names. Enum
  values are English (D12); Portuguese labels live in the UI.
- Put integrity rules in the database: `notNull`, foreign keys, unique indexes, `check`
  constraints. The full planned model is `docs/database/schema.dbml`.
- After editing the schema: `pnpm --filter @escolinha/api db:generate`, review the SQL it writes in
  `apps/api/drizzle/`, commit it. Never edit an already-merged migration; add a new one.
- Apply locally with `pnpm --filter @escolinha/api db:migrate`. Deploy runs migrate then the
  idempotent seed (`src/db/seed.ts`); default catalog rows belong in the seed.
- **One schema change at a time:** a schema change lands in its own small PR, merged before the
  code that uses it. The backend agent owns the schema; the frontend agent never touches it.
- Migrations must be safe on a database with data: add columns as nullable or with a default, and
  never drop or rename in the same release that stops using a column.

## Checklist for a new module

- [ ] Folder and files follow the layout; names in English
- [ ] Routes follow `api-route-and-contract`; client regenerated
- [ ] Service checks permission before anything else (`permissions-rbac`)
- [ ] Only the repository touches tables
- [ ] Registered in `app.ts` with explicit options
- [ ] Unit tests for rules, integration tests for every route (`testing-conventions`)

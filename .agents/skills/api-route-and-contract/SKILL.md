---
name: api-route-and-contract
description: Use when adding or changing an API route: Zod schemas for every input and response status, OpenAPI export and client regeneration, and the api:check gate.
---

# API route and contract

The API is contract-first. Routes declare Zod schemas, the OpenAPI document is exported from them,
and the panel's client is generated from that document. The front end never hand-writes a request.

```
route + Zod schemas ──pnpm api:spec──▶ packages/api-client/openapi.json
                    ──pnpm api:client─▶ packages/api-client/src/generated/ (client + TanStack hooks)
```

Both outputs are committed. CI runs `pnpm api:check` and fails if either is stale.

## Declaring a route

Worked example: `apps/api/src/modules/health/health.routes.ts`.

```ts
export const healthRoutes: FastifyPluginAsyncZod<{ db: Db }> = (app, options) => {
  app.get(
    '/health',
    {
      schema: {
        tags: ['system'],
        summary: 'Liveness and database check',
        response: { 200: healthResponseSchema, 503: healthResponseSchema },
      },
    },
    async (_request, reply) => {
      /* ... */
    },
  );
  return Promise.resolve();
};
```

Rules:

- Type the plugin as `FastifyPluginAsyncZod`. Paths are relative; `apps/api/src/app.ts` registers
  the plugin with `prefix: '/api'`.
- Declare a Zod schema for **every input the handler reads**: `params`, `querystring`, `body`.
  Give strings a `max()`. Coerce and validate IDs.
- Declare a schema for **every status the route can return**, errors included (400, 401, 403, 404,
  409…). An undeclared status is a contract bug.
- **The response schema is an allowlist.** Fields not in it are stripped before they leave the
  server. Write a schema per audience when roles see different fields; never return a database row
  through a wide schema.
- Every route has `tags` (the module name) and a `summary` (English, one line). They name the
  generated hook.
- Schemas live in `<module>.schemas.ts`. A schema the panel also needs for a form goes in
  `packages/shared` and is imported by both.
- JSON fields are `camelCase`. Enum values are English, lower `snake_case`. Dates are ISO 8601
  strings; a calendar date is `YYYY-MM-DD`.
- Public, unauthenticated routes live under `/api/public/*` (plus `/api/health` and the login,
  invite and password routes under `/api/auth`). Everything else requires a session: add
  `onRequest: requireSession` from `apps/api/src/modules/auth/auth.plugin.ts`, then read the caller
  from `request.actor` (an `Actor` from `@escolinha/shared`, null when anonymous).
- Every non-GET request must carry `Origin` equal to `APP_URL`, or the API answers 403 before the
  route runs (`apps/api/src/http/origin-check.ts`). Integration tests send it on every non-GET.

**Error responses** share one shape, `{ error: { code, message } }` (M3-D15): `code` is English
snake_case (`unauthorized`, `forbidden`, `not_found`, `validation_failed`, `rate_limited`, …),
`message` is pt-BR for the panel to show. The schema and helpers live in
`apps/api/src/http/errors.ts`:

- declare `errorResponseSchema` for every error status the route can answer
  (`401: errorResponseSchema`); never invent a per-route error body;
- throw `unauthorized()`, `forbidden()`, `notFound()` or `rateLimited()` (each takes an optional
  code and message), or `new HttpError(status, code, message)`, from a service or hook; the app's
  error handler turns it into the body;
- validation failures (400 `validation_failed`), unknown routes (404) and unexpected errors (500
  `internal_error`, details only in the log) already answer with the shared body.

A 204 declares `204: z.undefined().describe('No content')` and answers `reply.code(204).send()`.

## After changing any route or schema

```bash
pnpm api:spec      # writes packages/api-client/openapi.json
pnpm api:client    # regenerates packages/api-client/src/generated/
pnpm api:check     # must pass: regenerates both and fails on any diff
```

Commit the regenerated files in the same PR as the route. Never edit `openapi.json` or anything
under `generated/` by hand. On a rebase conflict in those files: take either side, rerun the two
commands, commit.

## Tests the route needs

In `<module>.routes.int.test.ts` (see `testing-conventions`):

- the success case, asserting status and body;
- invalid input → 400, for any route with params, query or body;
- no session → 401, and a session without permission → 403, with nothing changed in the database
  (see `permissions-rbac`);
- a field the caller must not see is absent from the body.

## Working in parallel with the front end

Land the route **stub** first: schemas, a handler that returns a fixed valid response, and the
regenerated client, in a small PR. The frontend agent then builds against the generated hooks with
MSW mocks while the backend implements the real handler. A later contract change is its own small
PR, merged before the code that depends on it.

## Checklist

- [ ] Schemas for every input and every response status
- [ ] Response schema exposes only what this caller may see
- [ ] `tags` and `summary` set
- [ ] `pnpm api:spec && pnpm api:client` run, output committed, `pnpm api:check` passes
- [ ] Integration tests: success, 400, 401/403

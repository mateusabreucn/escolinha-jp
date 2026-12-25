---
name: testing-conventions
description: Use when writing or changing any test: where unit, integration (Testcontainers), web (Testing Library + MSW) and E2E (Playwright) tests live, how they are named, and the commands that run them.
---

# Testing conventions

Work test-first (`superpowers:test-driven-development`): write the test from the acceptance
criterion, run it, watch it fail for the right reason, then implement. A test you never saw fail
proves nothing.

## Where tests live

| Kind            | File                                          | Runs with                              | Use for                                                                                             |
| --------------- | --------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Unit            | `*.test.ts` next to the code                  | `pnpm test`                            | Pure rules: category calculation, mark parsing, attendance %, the permission matrix, config parsing |
| API integration | `apps/api/src/modules/<module>/*.int.test.ts` | `pnpm test:integration` (needs Docker) | Every route, against a real Postgres                                                                |
| Web component   | `apps/web/src/**/*.test.tsx`                  | `pnpm test`                            | Components, pages, routing, with the API mocked by MSW                                              |
| Root scripts    | `scripts/*.test.ts`                           | `pnpm test:scripts`                    | Repo tooling such as `check-agents`                                                                 |
| E2E             | `e2e/tests/*.spec.ts`                         | `pnpm test:e2e`                        | A few whole flows in a real browser                                                                 |

One package: `pnpm --filter @escolinha/api test`. One file: `pnpm --filter @escolinha/web exec vitest run src/pages/login-page.test.tsx`.

`apps/site` runs Vitest and Testing Library too (`apps/site/src/**/*.test.ts(x)`): views are rendered
with plain data, no network. What needs a real browser (first screen, no JavaScript, motion, layout
shift) is in `e2e/tests/site-home.spec.ts`.

## API integration tests

- Start a disposable database with `startTestDatabase()` from
  `apps/api/test/helpers/test-database.ts` in `beforeAll`, and `stop()` it in `afterAll`. It runs
  Postgres 18 in Testcontainers with all migrations applied. Never mock the database.
- Build the app with `buildApp(...)` and call routes with `app.inject(...)`.
  `apps/api/src/modules/health/health.routes.int.test.ts` is the worked example.
- Assert the status code and the response body.
- **Every protected route has a denied-access test**: a caller without permission gets 401 or 403,
  and nothing changes in the database. See `permissions-rbac`.
- Also test invalid input (400) for any route with a body or query.

## Web tests

- Testing Library with jsdom. Setup is `apps/web/src/test/setup.ts`.
- Mock HTTP with MSW: `server.use(http.get(...))` from `apps/web/src/test/msw-server.ts`. Unhandled
  requests fail the test. Never mock the generated client or `fetch` directly.
- Query like a user: `getByRole`, `getByLabelText`, with the visible pt-BR text. Avoid test ids.
- Cover the loading, empty and error states of any screen that loads data.
- `apps/web/src/pages/home-page.test.tsx` is the worked example.

## E2E tests

- Playwright runs against the **built** apps, so run `pnpm build` first. It needs the dev Postgres
  migrated and seeded (`docker compose -f deploy/compose.dev.yml up -d`, then
  `pnpm --filter @escolinha/api db:migrate` and `db:seed`). Seed with
  `BOOTSTRAP_ADMIN_EMAIL=admin-e2e@example.org`: `e2e/global-setup.ts` accepts that admin's invite
  (token read from `email_outbox`; the e2e API runs with `EMAIL_DRIVER=log`). Use a throwaway
  database, since the access tests create users.
- Two projects in `e2e/playwright.config.ts`: `mobile` (360×780, touch) and `desktop` (1280×800).
  Every test must pass in both. Design for mobile first.
- Keep E2E for whole flows (enrollment → approval → first login; training → roll call → feedback)
  and smoke checks. Rules and edge cases belong in unit and integration tests.

## Writing good tests

- The name states the behaviour: `returns 503 when the database is unreachable`, not `health test`.
- One behaviour per test. Arrange, act, assert.
- Test what the code does, not how: no assertions on private functions or on mock calls when a
  real outcome can be checked.
- No sleeps or fixed timeouts. Use `findBy*`, `waitFor` or Playwright's auto-waiting `expect`.
- Tests don't depend on each other or on run order. Each creates the data it needs.
- Dates: never depend on today's date. Pass the clock in, or use fixed dates.
- A bug fix starts with a test that reproduces the bug.

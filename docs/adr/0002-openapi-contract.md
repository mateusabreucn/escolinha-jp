# 0002. Contract-first API with a committed OpenAPI file

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

Backend and frontend are built in parallel, often by different agents, and must never disagree about request and response shapes. Hand-written clients and duplicated types drift silently.

## Decision

The API contract is generated from the code and committed.

1. Routes are declared with Zod schemas (`fastify-type-provider-zod`), which also validate input at runtime.
2. `pnpm api:spec` writes `packages/api-client/openapi.json` deterministically (sorted keys, no database needed).
3. `pnpm api:client` generates a typed client and TanStack Query hooks with `@hey-api/openapi-ts`.
4. CI runs `pnpm api:check`, which regenerates both and fails on any difference.
5. Response schemas are an allowlist: a field that is not in the schema never leaves the server.

The backend owns the schema, migrations, `packages/shared` and the contract. The frontend consumes the generated client and never edits it by hand.

## Consequences

- A stale contract cannot be merged; frontend work can start from route stubs and MSW mocks built from the spec.
- Contributors must remember to run `pnpm api:spec && pnpm api:client` after changing a route. The check tells them when they forgot.
- Generated files appear in diffs; they are marked `linguist-generated` and excluded from lint and format.
- Scalar documentation is served from the same spec outside production.

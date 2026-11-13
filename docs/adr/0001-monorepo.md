# 0001. One pnpm monorepo with one container per app

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

The system has an API, an internal panel and a public site, all written in TypeScript by one developer who works mostly through AI agents. They share validation rules, the permission policy and the API contract. The panel needs a static, installable PWA; the public site needs server rendering and good SEO.

## Decision

Keep everything in one repository: `pnpm` workspaces with Turborepo, Node.js 24 LTS.

- `apps/api` (Fastify), `apps/web` (React + Vite), `apps/site` (Next.js).
- `packages/shared`, `packages/api-client` (generated), `packages/design-tokens`.
- Each app ships as its own container image. The panel is static files, the site is a Next.js standalone server, the API is a Node server.

The panel stays on Vite and the site on Next.js: the panel is an authenticated PWA that gains nothing from server rendering, and the site needs it.

## Consequences

- One pull request can change the contract and both consumers, and CI proves they still fit together.
- Shared code is imported, never copied. Packages must stay small and free of app-specific dependencies.
- Three images to build and deploy instead of one; Turborepo (`turbo prune`) keeps each image small and its build cache effective.
- Two frontend toolchains to maintain; design tokens are shared so the two UIs do not drift.

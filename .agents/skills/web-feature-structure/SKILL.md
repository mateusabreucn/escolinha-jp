---
name: web-feature-structure
description: Use when building panel UI in apps/web: feature folders, routing, data through generated TanStack Query hooks, forms, mobile-first layout and loading, empty and error states.
---

# Web feature structure

`apps/web` is the panel: React 19, Vite, react-router 7, TanStack Query 5, Tailwind v4 and
shadcn-style primitives. It is a PWA used mostly on phones, by coaches on a track and by parents.

Also load `ui-language-ptbr` for any text and `brand-guidelines` for any colour or logo decision.
For layout and visual quality, build on the installed `responsive-design` and
`design-taste-frontend` skills.

## Where code goes

```
apps/web/src/
  features/<feature>/        One folder per domain area (athletes, enrollment, attendance…)
    <name>-page.tsx          Route-level screens
    <name>.tsx               Components used only by this feature
    use-<name>.ts            Hooks used only by this feature
    *.test.tsx               Tests next to what they test
  components/ui/             Shared primitives (button, card, input, label). No domain logic
  components/app-shell/      Header, navigation (nav-items.ts)
  pages/                     Screens that belong to no feature (home, login)
  lib/                       Small shared helpers (utils.ts has `cn`)
  router.tsx                 All routes
```

- Files are `kebab-case`; components are named exports in `PascalCase`. Import with the `@/` alias.
- A component moves to `components/` only when a second feature needs it.
- Features don't import from each other's folders. Share through `components/`, `lib/` or
  `packages/shared`.
- New primitives follow the existing ones in `components/ui/`: Radix, `class-variance-authority`
  and `cn`, styled only with design tokens.

## Routes and navigation

- Register every screen in `apps/web/src/router.tsx` under the layout route. Paths are pt-BR and
  lower case: `/atletas`, `/atletas/:id`, `/entrar`.
- Main sections get an entry in `components/app-shell/nav-items.ts` (label, path, lucide icon). The
  bottom navigation fits at most five items; the rest go behind "Mais".

## Data

- **Only through the generated client**: `@escolinha/api-client` exports TanStack Query options and
  mutations for every route. Never call `fetch` or hand-write a URL or a response type.

  ```tsx
  const { data, isPending, isError } = useQuery({ ...getApiInventorySummaryOptions() });
  ```

  Worked example: `apps/web/src/features/inventory/low-stock-home-card.tsx`.

- If the hook you need doesn't exist, the route isn't in the contract yet. That is a backend change
  (`api-route-and-contract`), not something to work around.
- After a mutation, invalidate the queries it affects using the generated query keys.
- Server data stays in TanStack Query. Don't copy it into `useState` or a global store.
- The panel and the API share an origin, so URLs are relative and the session is a cookie.

## Every data screen has four states

1. **Loading:** a skeleton or "Carregando…", never a blank screen.
2. **Empty:** a sentence and, when the user can fix it, the action ("Nenhum atleta encontrado.").
3. **Error:** a pt-BR message and "Tentar novamente". Never show a raw error or status code.
4. **Success.**

A 403 from the API shows "Você não tem permissão para ver isto." Hiding the button is not enough.

## Forms

- `react-hook-form` with the Zod schema from `packages/shared` (the same one the API validates
  with), through the Zod resolver.
- Every field has a visible `<Label>`. Errors appear under the field, in pt-BR, linked with
  `aria-describedby`.
- Use the right `type`, `inputMode` and `autoComplete` so phones show the right keyboard.
- Disable the submit button while sending and show progress. Keep what the user typed on error.
- CPF, phone and dates are masked as typed and validated with the shared rules (`isValidCpf`).

## Mobile-first

- Design at **360 px first**, then widen. No horizontal scroll at any width.
- Touch targets are at least 44 px: `min-h-11` on anything tappable.
- Navigation is the bottom bar below `md` and the sidebar from `md` up. Keep page content clear of
  the bottom bar (`pb-24 md:pb-4` on `main` already does this).
- Primary actions sit within thumb reach. Roll call and feedback must work one-handed.
- Lists become cards on small screens; tables only from `md` up.
- Respect the safe areas: `env(safe-area-inset-bottom)`.

## Accessibility (WCAG 2.1 AA on core flows)

- Semantic elements first: `button`, `a`, `nav`, `main`, headings in order, one `h1` per screen.
- Visible focus on every interactive element (`focus-visible:outline-ring`).
- Icons next to text are `aria-hidden`; icon-only buttons have an `aria-label` in pt-BR.
- State is never shown by colour alone.

## Tests

Component tests with Testing Library and MSW; cover the four states and the main interaction. See
`testing-conventions`.

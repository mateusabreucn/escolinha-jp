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
  components/ui/             Shared primitives (page, button, input, tooltip). No domain logic
  components/app-shell/      Header (theme, "Acessibilidade", account menu), navigation (nav-items.ts)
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

## Every screen is a `Page`

`components/ui/page.tsx` owns the padding, the width and the three areas of a screen. A screen never
writes its own `h1`, page padding or centred `max-w-*`.

```tsx
<Page
  title="Usuários"
  actions={canCreate && <Button>Novo usuário</Button>}
  toolbar={<FilterBar … />}
>
  <DataList … />
</Page>
```

- **From `md`** the header, the side menu, the title row and the toolbar stay; only the content
  scrolls. In a window too short for that (`shell-fixed` in `index.css`) the whole page scrolls.
  **Below `md`** the document scrolls. Never add another full-height scroll area or a `100vh`.
- **Width:** `full` (default) for lists, tables and dashboards. `width="form"` for a form or a long
  text: a readable line from the left edge. Put `PageColumns` inside when the sections can sit side
  by side (`equal`), or for a text with a side area (`aside`).
- **`back`** is the way out of a detail, a form or a settings screen: `{ to, label }`, with the label
  as an action that names where it goes ("Voltar aos atletas"). `Page` draws it: a small outlined
  button with an arrow on a row of its own above the title, at the left edge of the content, in the
  same place on every screen. Never draw another one, in the page padding or at the end.
- **No link is underlined at rest.** An action ("Ver todo o mural", "Baixar modelo") is a
  `<Button asChild variant="link" size="flush">`: its text lines up with the column. A name in a list
  is `rowHref`, `RowLink` or `CellLink`, which tell it by weight and colour and underline it on hover.
  Only links inside running text (`MarkdownView`, the consent text) are underlined. A test
  (`underlined-links.test.ts`) fails on any other.
- **Tabs and filters go in `toolbar`.** A tab that is its own component reaches the title row with
  `<PageActions>` and the filter row with `<PageToolbar>`.
- **One create button per screen**, always in the title row, tabs included, even with an empty list.
  An empty state carries no create or "go to" button; only "Limpar filtros" when a search has no
  results.
- **Loading, error and no-permission states render in the same `Page`**, with the same title, so
  nothing moves when the data arrives.

## Tooltips

- `<Tooltip label="…">` (`components/ui/tooltip.tsx`) around one focusable element. Never the native
  `title` attribute: a test (`native-title.test.ts`) fails on it.
- Use it to name an icon-only button, which **keeps its `aria-label`**, or to show a text that was
  cut. `DataList` already does the second by itself, only when the text really does not fit.
- It never opens on touch, so it is never the only place of an information.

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
- **Photo of a person:** build its address with `usePhotoVersion` and send it with `usePhotoUpload`
  (`components/photo/`). The address of a photo never changes, so without the version the browser
  keeps showing the old one, or the one of whoever was signed in before.
- Server data stays in TanStack Query. Don't copy it into `useState` or a global store.
- The panel and the API share an origin, so URLs are relative and the session is a cookie.

## Every data screen has four states

1. **Loading:** a skeleton or "Carregando…", never a blank screen.
2. **Empty:** `EmptyState`, a sentence that says what is missing and what to do, with no button (the
   create button is in the title row).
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
  the bottom bar: the shell reserves its height and the safe area, a screen adds nothing.
- Primary actions sit within thumb reach. Roll call and feedback must work one-handed.
- Lists become cards on small screens; tables only from `md` up. With a large text (125% or more, from
  the "Acessibilidade" menu) also where the main area is narrow; `DataList` does it. Check a new
  screen at 150%, at 1280×720 and 360×640.
- Respect the safe areas: `env(safe-area-inset-bottom)`.

## Accessibility (WCAG 2.1 AA on core flows)

- Semantic elements first: `button`, `a`, `nav`, `main`, headings in order, one `h1` per screen.
- Visible focus on every interactive element (`focus-visible:outline-ring`).
- Icons next to text are `aria-hidden`; icon-only buttons have an `aria-label` in pt-BR.
- State is never shown by colour alone.

## Tests

Component tests with Testing Library and MSW; cover the four states and the main interaction. See
`testing-conventions`.

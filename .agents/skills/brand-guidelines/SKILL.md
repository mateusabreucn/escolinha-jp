---
name: brand-guidelines
description: 'Use when making any visual change in apps/web, apps/site or packages/design-tokens: palette roles, contrast rules, logo usage, typography, brand asset paths and how to regenerate them.'
---

# Brand guidelines (Branding v3)

Escolinha JP keeps its **original emblem**: the yellow shield with the three athletes, the indigo
ribbon "ESCOLINHA JP" and the ring "Escolinha de Atletismo e Fundação Social JP · Rio Verde-GO".
It is on the uniforms, so it is **never redrawn, simplified or recoloured**. v3 (2026-11-17) adds
our layer around it: the client's blue and yellow as tokens, Barlow typography, lockups and
applications. The visual brand kit is the "Manual de Marca Escolinha JP" artifact.

## Colours are tokens

All colours come from `packages/design-tokens/src/tokens.css`, mapped to Tailwind in `theme.css`.
Use the token classes (`bg-primary`, `text-muted-foreground`). Never write a hex value or an
arbitrary colour class in `apps/web` or `apps/site`. A new colour need is a new token, in the
tokens package, with a contrast test.

| Token                        | Value                 | Role                                                  |
| ---------------------------- | --------------------- | ----------------------------------------------------- |
| `primary`                    | `#004FA6`             | Azul JP: primary buttons, header, links, headings     |
| `primary-foreground`         | `#FFFFFF`             | Text on Azul JP (7.9:1)                               |
| `accent`                     | `#FFCC00`             | Amarelo JP: highlights, badges, CTA on blue           |
| `accent-foreground`          | `#1E083F`             | Índigo JP (the emblem's ink) on Amarelo JP (12:1)     |
| `ring`                       | `#004FA6`             | Focus outline on light surfaces (7.9:1 on white)      |
| `background`                 | `#FFFFFF`             | Page background                                       |
| `foreground`                 | `#1E083F`             | Body text, Índigo JP (18:1)                           |
| `muted`                      | `#EEF3FA`             | Blue-tinted surface: hover, subtle panels             |
| `muted-foreground`           | `#4B4763`             | Secondary text (8.8:1 on white, 7.9:1 on muted)       |
| `border`                     | `#DCE2EE`             | Borders and dividers (decoration only, never alone)   |
| `surface-inverse`            | `#00336D`             | Deep blue band: site footer, hero band, dark sections |
| `surface-inverse-foreground` | `#EEF2FA`             | Text on the deep blue band (11:1)                     |
| `success` / `danger`         | `#15803D` / `#B91C1C` | Status only, never decoration                         |

The emblem's own yellow (`#FFF200`) lives only inside the logo files. It is not a UI colour.
`contrast.test.ts` pins primary, accent and the indigo to the client's values: they are fixed by
the logo and the uniforms, so do not "improve" them.

## The yellow rule

Amarelo JP on white is 1.51:1: unreadable. So:

- **Never yellow text on a light surface.** Never `text-accent`, and never `var(--color-accent)`
  as a text, icon or border-on-white colour in CSS or inline styles. A guard test
  (`packages/design-tokens/src/brand-usage.test.ts`) fails on the `text-accent` class; it does not
  catch CSS or inline styles, so that part is on you.
- **Yellow is a background with indigo on top:** `bg-accent text-accent-foreground`.
- On blue (`primary`, `surface-inverse`) yellow may also be text, a focus outline or a small mark
  (`focus-visible:outline-accent`); yellow on Azul JP is 5.2:1, on the deep band 8.2:1.
- Yellow is the one thing that should stand out (a badge, the active nav item, the main CTA on a
  blue band), not a large surface and not every button.

## Other colour rules

- Primary actions are Azul JP (`bg-primary text-primary-foreground`). One per screen. On a blue
  band the primary action flips to yellow (`bg-accent text-accent-foreground`).
- Body text is `foreground`; secondary text is `muted-foreground`. Nothing lighter carries text.
- Every text/background pair must reach WCAG AA (4.5:1). The pairs are tested in
  `packages/design-tokens/src/contrast.test.ts`; add a pair there when you introduce one.
- State is never shown by colour alone: pair it with weight, an icon, text or `aria-current`.
- No gradients over the brand colours and no extra accent colours. The panel has a dark theme and
  three colour options (next section); the site has one look, with `surface-inverse` bands.

## Panel themes and colour options (apps/web)

The panel has a light and a dark theme, switched by the header's sun and moon button, and, for each,
three sets of status colours, chosen in its "Acessibilidade" menu. The values are in `panel-colors.css`; read `panel-themes.md`, beside
this file, before adding a token or a floating layer. What every screen follows:

- **A component never knows the theme:** no `dark:` class and no colours of its own. Use the role.
- Azul JP has two roles: **`primary` is a fill** under white text, **`link` is the blue that is
  read** (links, linked titles, icons, the chosen tab). `text-primary` is an error.
- A floating layer takes `surface-raised`, not `bg-background`.
- Statuses are `success`, `danger`, `info`; each colour option changes them, so never pick one for its
  hue and never leave a state to colour alone.

## Typography

| Token            | Family                     | Use                                                      |
| ---------------- | -------------------------- | -------------------------------------------------------- |
| `--font-display` | Barlow Condensed (700–900) | Headings, numbers, labels on the site. Italic for impact |
| `--font-sans`    | Barlow (400–600)           | Body text, forms, panel UI                               |

- Barlow Condensed Black Italic echoes the emblem's italic ribbon lettering; it is our layer, the
  emblem keeps its own lettering.
- Both are OFL fonts. Self-host them (`next/font/google` in the site, `@fontsource/barlow` in the
  panel); never link Google Fonts from a page. Until an app loads them, the system stack renders.
- Display type is uppercase or sentence case, never both in one heading. Body text stays at 16 px
  minimum, line height 1.5, max 65 characters per line.

## Panel density (apps/web)

The panel is a tool used for hours: calm, compact, content-first. The tokens are in
`tokens.css` (raw values) and `panel.css` (Tailwind mapping, imported by `apps/web` only; the site
keeps Tailwind's own scale).

- **Type scale:** xs 12, sm 14, base 16, lg 18, xl 22, 2xl 28 px. Controls and lists use 14 px
  (`md:text-sm`) from `md` up and 16 px on phones (`text-base`, which also stops iOS zooming on
  focus). Running text and long reads stay 16 px. Barlow Condensed only for the page title (`h1`),
  sentence case.
- **Control height:** `md:min-h-control` 36 px from `md`, `md:min-h-control-sm` 32 px for row
  actions, and `min-h-11` (44 px) below `md`. Use `min-h-…` so a wrapped label grows the control.
- **Header:** 72 px from `md` with the shield at 52 px (56 px and 40 px on phones). Beside the
  shield, "Hub Escolinha JP" in Barlow semibold, one link to the home with it: two lines with a large
  text on a phone, never an ellipsis, no foundation name. At the right, in this order: theme button,
  "Acessibilidade", account menu (`Avatar`: photo or initials; first name from `md`). 44 px each.
- **Layout comes from `Page`** (`components/ui/page.tsx`): padding, width, title row, filter row. Use
  space, type size and alignment to group things; do not wrap each block in a bordered card.
- **Radius, one rule:** controls and buttons `rounded-md` (8 px); dialogs and panels `rounded-lg`
  (12 px); list cards `rounded-md`. No other radius.
- **Surfaces:** `background` page, `surface-raised` floating layers, `muted` only for hover and subtle bands, a hairline `border` on lists.
  Shadow only on floating layers (dialog, popover, tooltip, toast). No gradients, glows or coloured shadows.
- **Tooltip** (`components/ui/tooltip.tsx`): `background` on `foreground` (so it inverts in the dark theme), 14 px, `rounded-md`. Never the
  native `title`. When to use one: `web-feature-structure`.
- **Buttons** (`components/ui/button.tsx`, shadcn base): `primary` (Azul JP, one per screen),
  `secondary` (outline), `ghost`, `danger`, and `link` (no underline, hover on `muted`, an icon if
  wanted; use it for "Esqueci minha senha" and links inside a page). Sizes `default`, `sm` (row
  actions) and `flush` (a `link` whose text lines up with its column). `loading` keeps the label's width. Every enabled control has the pointer
  cursor, a disabled one `not-allowed`.
- **Active menu item:** `bg-accent text-accent-foreground` (indigo on yellow, 12:1), semibold, with
  a 22 px icon instead of 20 px. If that reads weak, fall back to `muted` with a 4 px yellow bar.
- **Focus:** one ring, 2 px solid `ring` with a 2 px offset (`--focus-ring-*`); on blue surfaces
  `focus-visible:outline-accent`.
- **Icons:** `lucide-react`, stroke 1.75 set once in `index.css`.
- Every text/surface pair of these controls is listed in `packages/design-tokens/src/panel-pairs.ts`
  and held to AA by `panel-colors.test.ts`, in every theme and colour option. A new control pair goes
  in that list.
- **shadcn/ui** is the component base. Add components with a pinned CLI
  (`pnpm dlx shadcn@4.24.1 add <name>` in `apps/web`, never `@latest`), then restyle them with these
  tokens. The CLI rewrites imports (`cn`, Radix): check the result, keep `@/lib/utils` and the
  `@radix-ui/*` packages already in `package.json`, and do not accept new packages you did not ask for.

## Logos

The repo keeps only the two logo files the code needs, in `packages/design-tokens/brand/logos/`.
Both are the client's CorelDRAW masters converted to SVG, unchanged except for rounded
coordinates. Text is outlined, so no file needs a font.

| File         | Name                 | Use                                                         |
| ------------ | -------------------- | ----------------------------------------------------------- |
| `emblem.svg` | Selo (indigo ring)   | Full logo on white, light or yellow surfaces (120 px+)      |
| `shield.svg` | Escudo (ring hidden) | Any surface. Header, login, favicons, avatars, under 120 px |

The other variants (white-ring and one-colour seals, lockups with Barlow, wordmark, app icon,
email signatures, letterheads) and the client's source PDFs live in the "Manual de Marca Escolinha
JP" artifact. Add one to the repo only when code uses it.

Rules:

- **Never redraw, simplify, recolour or rearrange the emblem or shield.** Our typography goes next
  to it, never inside it.
- **Minimum sizes:** emblem 120 px wide on screen, 30 mm in print (the ring text is unreadable
  below that: use the shield); shield 16 px.
- **Clear space:** at least ¼ of the shield's width on every side.
- Always set `width` and `height` from the file's `viewBox` ratio (shield 1:1, emblem 192:204).
- `emblem.svg` only on white, `muted` or `accent`; on blue use the shield or the white-ring seal
  from the brand kit.
- Never stretch, crop, rotate, outline or add shadows or effects.
- `alt="Escolinha JP"` when the logo stands alone; `alt=""` when the name is written next to it.

## Asset files

Everything below is **generated** from `brand/logos/` and committed:

- `apps/web/public/icons/`: `icon-192.png`, `icon-512.png`, `maskable-512.png` (shield inside the
  80% safe zone on Azul JP), `apple-touch-icon-180.png`, `favicon-32.png`, `favicon-16.png`
- `apps/web/public/brand/`: `shield-mark.png`, `shield.svg`
- `apps/site/src/app/icon.png`, `apple-icon.png`; `apps/site/public/brand/shield.svg`

The list of outputs and sizes is `packages/design-tokens/scripts/brand-outputs.ts`. Never edit a
generated file by hand or add an icon outside that list. To use another logo in an app, add it to
that list as a `copy` output.

```bash
pnpm brand:assets    # regenerates every output; re-running must leave git status clean
```

The PWA manifest (`apps/web/vite.config.ts`) and `apps/web/index.html` use
`theme_color: '#004FA6'` and `background_color: '#FFFFFF'`. The `theme-color` tag of the page then
follows the theme (`BROWSER_BAR_COLORS`); the manifest cannot.

## Changing a logo

1. Only with the client's approval: the emblem is on the uniforms.
2. Start from the client's master files (in the brand kit), replace the SVG in `brand/logos/`
   (same file name), keep text outlined and the `viewBox` ratio, or update the sizes in
   `brand-outputs.ts` and every `width`/`height` that uses it.
3. Run `pnpm brand:assets` and commit the outputs.
4. Run `pnpm --filter @escolinha/design-tokens test`.

## Checklist

- [ ] Only token classes; no hex values in app code
- [ ] Panel: seen in both themes; blue text is `text-link`, a floating layer is `surface-raised`
- [ ] No yellow text on light surfaces; yellow backgrounds carry indigo text
- [ ] New text/background pair added to the contrast test (`panel-pairs.ts` for panel controls)
- [ ] Original emblem untouched; right file for the size and surface, with clear space and `alt`
- [ ] Assets regenerated with `pnpm brand:assets`, not edited by hand

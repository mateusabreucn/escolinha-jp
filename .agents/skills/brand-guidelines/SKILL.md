---
name: brand-guidelines
description: Use when making any visual change in apps/web, apps/site or packages/design-tokens: palette roles, contrast rules, logo usage, brand asset paths and how to regenerate them.
---

# Brand guidelines (Branding v1)

Escolinha JP's identity is a deep indigo and a bright yellow, taken from the client's logo. v1 is
built from raster logos (2026-11-16); the vector logo replaces them when the client sends the PDF.

## Colours are tokens

All colours come from `packages/design-tokens/src/tokens.css`, mapped to Tailwind in `theme.css`.
Use the token classes (`bg-primary`, `text-muted-foreground`). Never write a hex value or an
arbitrary colour class in `apps/web` or `apps/site`. A new colour need is a new token, in the
tokens package, with a contrast test.

| Token                | Value                 | Role                                                               |
| -------------------- | --------------------- | ------------------------------------------------------------------ |
| `primary`            | `#1E0A40`             | Deep indigo: buttons, header, links                                |
| `primary-foreground` | `#FFFFFF`             | Text on indigo (17.9:1)                                            |
| `accent`             | `#FEF100`             | Yellow: active navigation, highlights, badges. **Background only** |
| `accent-foreground`  | `#1E0A40`             | Text on yellow (15.2:1)                                            |
| `ring`               | `#1E0A40`             | Focus outline on light surfaces                                    |
| `background`         | `#FFFFFF`             | Page background                                                    |
| `foreground`         | `#1A1530`             | Body text (17.6:1)                                                 |
| `muted`              | `#F4F2F8`             | Indigo-tinted surface: hover, subtle panels                        |
| `muted-foreground`   | `#5B5570`             | Secondary text (7.1:1 on white, 6.4:1 on muted)                    |
| `border`             | `#E4E0EC`             | Borders and dividers                                               |
| `success` / `danger` | `#15803D` / `#B91C1C` | Status only, never decoration                                      |

## The yellow rule

Yellow on white is 1.18:1: unreadable. So:

- **Never yellow text.** Never `text-accent`, and never `var(--color-accent)` as a text, icon or
  border-on-white colour in CSS or inline styles. A guard test
  (`packages/design-tokens/src/brand-usage.test.ts`) fails on the `text-accent` class; it does not
  catch CSS or inline styles, so that part is on you.
- **Yellow is a background, always with indigo on top:** `bg-accent text-accent-foreground`.
- Yellow is an accent, not a surface. Use it for the one thing that should stand out on a screen
  (the active nav item, a badge, a highlight bar), not for large areas or for every button.
- On the indigo header, yellow may be used for focus outlines and small marks
  (`focus-visible:outline-accent`).

## Other colour rules

- Primary actions are indigo (`bg-primary text-primary-foreground`). One primary action per screen.
- Body text is `foreground`; secondary text is `muted-foreground`. Nothing lighter than
  `muted-foreground` carries text.
- Every text/background pair must reach WCAG AA (4.5:1). The pairs above are tested in
  `packages/design-tokens/src/contrast.test.ts`; add a pair there when you introduce one.
- State is never shown by colour alone: pair it with weight, an icon, text or `aria-current`.
- No dark mode, no gradients over the brand colours, no extra accent colours.
- Typography is the system font stack (`--font-sans`). No custom or display fonts.

## Logos

Two marks, never mixed up:

| Mark                                        | File                                 | Use                                    |
| ------------------------------------------- | ------------------------------------ | -------------------------------------- |
| **Emblem** (runner + "ESCOLINHA JP" ribbon) | `/brand/emblem.webp`                 | Login page, site                       |
| **Shield** ("JP" on the yellow shield)      | `/brand/shield-mark.png`, `/icons/*` | Panel header mark, PWA icons, favicons |

Rules:

- **Emblem max width is 80 CSS px** until the vector arrives: the source is 152 px wide, and
  anything larger blurs on 2× screens. Always set `width` and `height` to keep the 152:149 ratio.
- The shield mark in the header is 28 px tall (the file is 53×64, i.e. 2×).
- Never stretch, crop, recolour, rotate, outline or add shadows or effects to either mark.
- Keep clear space of at least ¼ of the mark's width on every side.
- The emblem goes on white or `muted` backgrounds only. On indigo, use the shield.
- `alt="Escolinha JP"` when the mark stands alone; `alt=""` when the name is written next to it.

## Asset files

Sources live in `packages/design-tokens/brand/source/` (`emblem.webp`, `emblem-outlined.webp`,
`shield.webp`). Everything else is **generated** from them and committed:

- `apps/web/public/icons/` — `icon-192.png`, `icon-512.png`, `maskable-512.png` (shield inside the
  80% safe zone on indigo), `apple-touch-icon-180.png`, `favicon-32.png`, `favicon-16.png`
- `apps/web/public/brand/` — `shield-mark.png`, `emblem.webp`
- `apps/site/src/app/icon.png`, `apple-icon.png`; `apps/site/public/brand/emblem.webp`

The list of outputs and sizes is `packages/design-tokens/scripts/brand-outputs.ts`. Never edit a
generated file by hand or add an icon outside that list.

```bash
pnpm brand:assets    # regenerates every output; re-running must leave git status clean
```

The PWA manifest (`apps/web/vite.config.ts`) uses `theme_color: '#1E0A40'` and
`background_color: '#FFFFFF'`.

## When the vector logo arrives

1. Export the emblem and the shield from the PDF as transparent PNG or WebP, at least 1024 px on
   the long side, and replace the files in `brand/source/` (same names).
2. Run `pnpm brand:assets` and commit the outputs.
3. Run `pnpm --filter @escolinha/design-tokens test`. Fix expected sizes in `brand-outputs.ts` if
   the emblem's ratio changed.
4. Raise the 80 px emblem limit here and in the pages that use it.
5. If the PDF's colours differ from `#1E0A40` / `#FEF100`, update `tokens.css` and this table; the
   contrast tests must still pass.

## Checklist

- [ ] Only token classes; no hex values in app code
- [ ] No yellow text; yellow backgrounds carry indigo text
- [ ] New text/background pair added to the contrast test
- [ ] Logos at the right size, undistorted, with correct `alt`
- [ ] Assets regenerated with `pnpm brand:assets`, not edited by hand

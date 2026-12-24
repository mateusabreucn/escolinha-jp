# Panel themes and colour options (apps/web)

The person switches the theme with the header's sun and moon button and chooses the colours in its
"Acessibilidade" menu (`features/preferences`). Until the first click the theme follows the device:
the saved `theme` is `null`, or the `system` of an earlier version. Everything is in `packages/design-tokens/src/panel-colors.css`, which only the panel imports: `data-theme` on
`<html>` is `light` or `dark`, and `data-colors` is `red-green` or `blue-yellow` (nothing for the
standard set). **A component never knows the theme**: no `dark:` class, no second set of colours, no
tint mixed in place (`bg-accent/30`). It uses the role, and the role changes.
`theme-classes.test.ts` fails on the classes that only work in the light theme.

One blue cannot be both a fill under white text and a text on a dark page, so the panel has two:

| Token                        | Light                 | Dark                  | Role                                                                  |
| ---------------------------- | --------------------- | --------------------- | --------------------------------------------------------------------- |
| `primary` (`primary-hover`)  | `#004FA6` (`#00336D`) | `#1A66C4` (`#2872D3`) | **Fill** under `primary-foreground`: buttons, chosen day, checked box |
| `link`                       | `#004FA6`             | `#8AB8FF`             | Blue that is **read**: links, linked titles, icons, chosen tab, bars  |
| `ring`                       | `#004FA6`             | `#8AB8FF`             | Focus outline                                                         |
| `header` (`header-hover`)    | `#004FA6` (`#00336D`) | `#00336D` (`#004FA6`) | The top bar                                                           |
| `background` / `foreground`  | `#FFFFFF` / `#1E083F` | `#10172A` / `#E8EDF7` | Page and text                                                         |
| `muted` / `muted-foreground` | `#EEF3FA` / `#4B4763` | `#1F2A44` / `#A9B5CC` | Hover, bands / secondary text                                         |
| `border`                     | `#DCE2EE`             | `#35435F`             | Dividers                                                              |
| `raised` / `raised-muted`    | `#FFFFFF` / `#EEF3FA` | `#1A2338` / `#2A3654` | A floating layer and its hover: use `surface-raised`, not these       |
| `attention`                  | `#FFF0B3`             | `#3D3516`             | A note that waits on someone, with `border-accent`                    |
| `scrim`                      | `#1E083F` at 50%      | black at 60%          | Behind a dialog                                                       |
| `logo-surface`               | `#FFFFFF`             | `#FFFFFF`             | Under the emblem, white in every theme                                |

- `accent` and `accent-foreground` are the same in both themes: Amarelo JP with indigo on top.
- **Floating layers** (dialog, popover, list, toast) take `surface-raised` instead of
  `bg-background`. On a dark page a shadow does not show, so the layer is lighter; the utility also
  moves `background` and `muted` for what is inside.
- **Status and chart colours** are `success`, `danger` (`danger-fill` under white text), `info`,
  `chart-training` and `chart-competition`. Each colour option changes these and nothing else: it is
  a set of colours, never a filter over the page. `red-green` turns success blue and danger orange;
  `blue-yellow` keeps green and red and moves info to plum. `panel-colors.test.ts` simulates each
  deficiency and requires a minimum distance between the statuses.
- A new token needs a value in both themes, and in each colour option if it is a status. A new pair
  goes in `panel-pairs.ts`: the test checks it in the six combinations, on the page and on a raised
  layer.
- **Text size** (90% to 150%) is the root font size, so sizes are in `rem` or Tailwind steps, never
  `px`. Media queries do not see it: from 125% `<html>` has `data-large-text`, and the variants
  `large-text:`, `as-table:` and `cut-cells:` (`index.css`) are for layouts that need another shape.
- `public/theme.js` applies the saved choice, or the device's theme, before the first paint (the CSP allows no inline
  script). It repeats `applyPreferences`; a test compares the two.

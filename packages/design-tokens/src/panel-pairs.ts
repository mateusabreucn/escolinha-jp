/**
 * Every text/surface pair the panel's shared controls use, as token names (`--color-<name>`).
 * The contrast test holds each one to WCAG AA (4.5:1), and the Button test checks that the
 * component really uses them, so a variant cannot drift from what was checked.
 */
export interface TokenPair {
  name: string;
  /** Token of the text (or icon) colour. */
  text: string;
  /** Token of the surface behind it. */
  surface: string;
}

export interface ButtonPair {
  text: string;
  surface: string;
  /** Surface on hover. */
  hoverSurface: string;
  /** True when the variant paints `surface` itself (the others sit on the page). */
  filled: boolean;
}

export const buttonVariantPairs = {
  primary: {
    text: 'primary-foreground',
    surface: 'primary',
    hoverSurface: 'surface-inverse',
    filled: true,
  },
  secondary: { text: 'foreground', surface: 'background', hoverSurface: 'muted', filled: true },
  ghost: { text: 'foreground', surface: 'background', hoverSurface: 'muted', filled: false },
  danger: { text: 'primary-foreground', surface: 'danger', hoverSurface: 'danger', filled: true },
  link: { text: 'primary', surface: 'background', hoverSurface: 'muted', filled: false },
} as const satisfies Record<string, ButtonPair>;

export const panelPairs: readonly TokenPair[] = [
  ...Object.entries(buttonVariantPairs).map(([name, pair]) => ({
    name: `button-${name}`,
    text: pair.text,
    surface: pair.surface,
  })),
  // The same text on the muted surface (a link or a ghost button inside a subtle band).
  { name: 'link-on-muted', text: 'primary', surface: 'muted' },
  { name: 'danger-text', text: 'danger', surface: 'background' },
  { name: 'danger-text-on-muted', text: 'danger', surface: 'muted' },
  // Navigation: idle, hovered and active (indigo on yellow; yellow is never text).
  { name: 'nav-idle', text: 'muted-foreground', surface: 'background' },
  { name: 'nav-hover', text: 'foreground', surface: 'muted' },
  { name: 'nav-active', text: 'accent-foreground', surface: 'accent' },
  // Text fields: typed text, placeholder, the clear button and its hover; the checkbox mark and
  // its outline (a control boundary, so it is held to the same bar as text).
  { name: 'input-text', text: 'foreground', surface: 'background' },
  { name: 'input-placeholder', text: 'muted-foreground', surface: 'background' },
  { name: 'input-clear', text: 'muted-foreground', surface: 'background' },
  { name: 'input-clear-hover', text: 'muted-foreground', surface: 'muted' },
  { name: 'checkbox-mark', text: 'primary-foreground', surface: 'primary' },
  { name: 'checkbox-outline', text: 'muted-foreground', surface: 'background' },
  // Dropdown: the chosen text, the chevron, an option under the pointer or keyboard (muted), and
  // the check mark of the chosen option (Azul JP, plain and on the muted hover).
  { name: 'select-text', text: 'foreground', surface: 'background' },
  { name: 'select-chevron', text: 'muted-foreground', surface: 'background' },
  { name: 'select-option-hover', text: 'foreground', surface: 'muted' },
  { name: 'select-check', text: 'primary', surface: 'background' },
  { name: 'select-check-on-hover', text: 'primary', surface: 'muted' },
  // Date field: a day, a day under the pointer, the weekday header, the chosen day (Azul JP), today
  // (indigo on Amarelo JP), and the calendar icon button, plain and hovered.
  { name: 'date-day', text: 'foreground', surface: 'background' },
  { name: 'date-day-hover', text: 'foreground', surface: 'muted' },
  { name: 'date-weekday', text: 'muted-foreground', surface: 'background' },
  { name: 'date-selected', text: 'primary-foreground', surface: 'primary' },
  { name: 'date-today', text: 'accent-foreground', surface: 'accent' },
  { name: 'date-icon', text: 'muted-foreground', surface: 'background' },
  { name: 'date-icon-hover', text: 'muted-foreground', surface: 'muted' },
  // Tooltip: white on the indigo of the text, so it reads over any surface, the blue header too.
  { name: 'tooltip-text', text: 'background', surface: 'foreground' },
  // Toast: the text, the status icons (Verde, Vermelho, Azul JP) and the close button on the white
  // card; the status is never colour only (icon and text carry it).
  { name: 'toast-text', text: 'foreground', surface: 'background' },
  { name: 'toast-success-icon', text: 'success', surface: 'background' },
  { name: 'toast-error-icon', text: 'danger', surface: 'background' },
  { name: 'toast-info-icon', text: 'primary', surface: 'background' },
  { name: 'toast-close', text: 'muted-foreground', surface: 'background' },
  { name: 'toast-close-hover', text: 'muted-foreground', surface: 'muted' },
  // Header actions sit on Azul JP; hovered, on the deep blue.
  { name: 'header-action', text: 'primary-foreground', surface: 'primary' },
  { name: 'header-action-hover', text: 'primary-foreground', surface: 'surface-inverse' },
];

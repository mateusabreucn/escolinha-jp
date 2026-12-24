/**
 * The panel's themes and colour options, as `panel-colors.css` declares them, and a reader of that
 * file for the tests. The app only uses `BROWSER_BAR_COLORS`.
 */
export const THEMES = ['light', 'dark'] as const;
export const COLOR_OPTIONS = ['standard', 'red-green', 'blue-yellow'] as const;
/** The page itself, or a floating layer (`surface-raised`), which has its own background and muted. */
export const SURFACES = ['page', 'raised'] as const;

export type Theme = (typeof THEMES)[number];
export type ColorOption = (typeof COLOR_OPTIONS)[number];
export type Surface = (typeof SURFACES)[number];

/** `<meta name="theme-color">`: the `header` token of each theme, needed before any CSS arrives. */
export const BROWSER_BAR_COLORS: Record<Theme, string> = { light: '#004fa6', dark: '#00336d' };

/** The declarations of every rule whose selector list has exactly `selector`, later ones last. */
function declarations(css: string, selector: string): [string, string][] {
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^{}]*)\}/g);
  return [...rules]
    .filter((rule) => rule[1]!.split(',').some((part) => part.trim() === selector))
    .flatMap((rule) =>
      [...rule[2]!.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((found): [string, string] => [
        found[1]!,
        found[2]!.trim(),
      ]),
    );
}

/** Every custom property on the root element for a theme and a colour option. */
export function panelTokens(
  css: string,
  theme: Theme,
  colors: ColorOption,
  surface: Surface = 'page',
): Map<string, string> {
  const dark = ":root[data-theme='dark']";
  const selectors = [
    ':root',
    ...(theme === 'dark' ? [dark] : []),
    ...(colors === 'standard' ? [] : [`[data-colors='${colors}']`]),
    ...(colors !== 'standard' && theme === 'dark' ? [`${dark}[data-colors='${colors}']`] : []),
  ];
  const tokens = new Map(selectors.flatMap((selector) => declarations(css, selector)));
  if (surface === 'raised') {
    for (const [name, value] of declarations(css, '@utility surface-raised')) {
      tokens.set(name, value);
    }
  }
  return tokens;
}

/** The `#RRGGBB` value of `--color-<name>`, through any `var()` it points to. */
export function colorOf(tokens: Map<string, string>, name: string): string {
  let value = tokens.get(`--color-${name}`);
  for (let hops = 0; hops < 5; hops++) {
    const target = value && /^var\((--[\w-]+)\)$/.exec(value)?.[1];
    if (!target) break;
    value = tokens.get(target);
  }
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) {
    throw new Error(`--color-${name} is not a #RRGGBB value (got ${value ?? 'nothing'})`);
  }
  return value.toLowerCase();
}

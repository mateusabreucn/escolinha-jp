/**
 * The colours a group can wear in the panel (`groups.color`, stored as `#RRGGBB`).
 *
 * Every value is a brand token from `tokens.css` (`group-colors.test.ts` keeps them equal), so
 * nothing here is a new colour. Status colours (success, danger) are left out: they mean status,
 * never decoration. A group is always identified by its name too; the swatch only helps.
 *
 * Amarelo JP is 1.51:1 on white. Use it only as a background (a filled swatch with a dark border),
 * never as text, an icon or a border colour on a light surface.
 */
export interface GroupColor {
  /** The `--color-*` token the value comes from, without the prefix. */
  token: string;
  value: string;
  /** The name shown next to the swatch. */
  label: string;
}

export const GROUP_COLORS: readonly GroupColor[] = [
  { token: 'primary', value: '#004fa6', label: 'Azul JP' },
  { token: 'surface-inverse', value: '#00336d', label: 'Azul profundo' },
  { token: 'accent', value: '#ffcc00', label: 'Amarelo JP' },
  { token: 'foreground', value: '#1e083f', label: 'Índigo JP' },
  { token: 'muted-foreground', value: '#4b4763', label: 'Cinza violeta' },
];

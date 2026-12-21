// DrawingML's preset colors, which are CSS's named colors (render/css-color.ts) in camel case with a
// few shorter spellings.

import { CSS_COLOR_NAMES } from './render/css-color';

/**
 * A DrawingML preset color (a:prstClr val, ST_PresetColorVal, ECMA-376 Part 1, 20.1.10.48) as
 * rrggbb, or null for a name that is none. The names are CSS's in camel case ("ltGray"), with dk,
 * lt and med for dark, light and medium, and the same colors.
 */
export function presetColorHex(name: string): string | null {
  if (!/^[A-Za-z]{3,24}$/.test(name)) return null;
  const css = name.replace(/^dk(?=[A-Z])/, 'dark').replace(/^lt(?=[A-Z])/, 'light').replace(/^med(?=[A-Z])/, 'medium').toLowerCase();
  // (rebeccapurple is CSS's alone)
  const hex = css === 'rebeccapurple' ? undefined : CSS_COLOR_NAMES.get(css);
  return hex ? hex.slice(1).toUpperCase() : null;
}

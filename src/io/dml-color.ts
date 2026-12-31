// DrawingML colour changes (ECMA-376 Part 1 §20.1.2.3): the lighter, darker, more or less
// saturated versions of a colour that themes, chart styles and Office's colour picker write as
// the colour element's children, as in <a:schemeClr val="accent1"><a:lumMod val="75000"/></a:schemeClr>.
// They are applied in the order written, each in the colour space the standard's examples use:
//  - tint and shade mix with white or black in linear RGB (a 50% tint of 00FF00 is BCFFBC, as
//    scrgbClr's 50% is BCBCBC: linear 0.5 in sRGB), as LibreOffice does to match Office;
//  - hue, saturation and luminance changes work on HSL of the sRGB colour (a 20% satMod of
//    00FF00 is 669966, a -20% lumOff 009900);
//  - red, green and blue changes, inverse and gray work on the sRGB components (a 50% blueMod of
//    0000FF is 000080).
// Alpha changes are not colours and are read where see-through amounts are.

import { presetColorHex } from '../css-colors';

/**
 * A DrawingML percentage as a fraction (1 is 100%): thousandths of a percent as Office writes
 * them ("50000"), or with a percent sign as Strict files and the standard's examples write them
 * ("50%"), which Office also reads ([MS-OI29500] 2.1.1239 and others).
 */
export function dmlFraction(v: string | null | undefined, dflt = 0): number {
  if (v === null || v === undefined || v.trim() === '') return dflt;
  const t = v.trim();
  const n = t.endsWith('%') ? parseFloat(t) / 100 : Number(t) / 100000;
  return Number.isFinite(n) ? n : dflt;
}

/** A DrawingML angle (ST_Angle, 20.1.10.3: 60,000ths of a degree) in degrees; `dflt` where there is none, or none that is a number. */
export function dmlDegrees(v: string | null | undefined, dflt = 0): number {
  const n = /^\s*[+-]?\d+(\.\d+)?\s*$/.test(v ?? '') ? Number(v) / 60000 : NaN;
  return Number.isFinite(n) ? n : dflt;
}

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

/**
 * How opaque a colour element (srgbClr, schemeClr...) makes its colour, 0 to 1, from `base`, the
 * opacity of the colour it starts from (for a theme fill style's placeholder colour, phClr, the
 * opacity of the colour it is used with). Its alpha changes in the order written: alpha sets the
 * opacity, alphaMod multiplies it, alphaOff adds to it (ECMA-376 Part 1, 20.1.2.3.1 to 20.1.2.3.3).
 */
export function opacityOf(clr: Element | null | undefined, base = 1): number {
  let a = clamp(base);
  for (const m of clr ? [...clr.children] : []) {
    const v = m.getAttribute('val');
    if (m.localName === 'alpha') a = clamp(dmlFraction(v, 1));
    else if (m.localName === 'alphaMod') a = clamp(a * dmlFraction(v, 1));
    else if (m.localName === 'alphaOff') a = clamp(a + dmlFraction(v, 0));
  }
  return a;
}

/** Whether the fill of a shape or a line (`el` holds it) is wholly see-through: its one color, or every stop of its gradient (ECMA-376 Part 1, 20.1.8.33). */
export function whollyClear(el: Element | null | undefined): boolean {
  const kid = (x: Element | null | undefined, name: string): Element | undefined => (x ? [...x.children].find((c) => c.localName === name) : undefined);
  const grad = kid(el, 'gradFill'), colors = grad ? [...(kid(grad, 'gsLst')?.children ?? [])].map((gs) => gs.firstElementChild) : [kid(el, 'solidFill')?.firstElementChild];
  return colors.length > 0 && colors.every((c) => !!c && opacityOf(c) === 0);
}
/**
 * A system color's RRGGBB (sysClr, ECMA-376 Part 1, 20.1.2.3.33): the color it last was, or, where the file has none
 * or a damaged one, white for the window's and black for the rest.
 */
export function systemColorHex(el: Element): string {
  const last = el.getAttribute('lastClr') ?? '';
  return /^[0-9a-f]{6}$/i.test(last) ? last : el.getAttribute('val') === 'window' ? 'FFFFFF' : '000000';
}

/** sRGB's transfer curve (IEC 61966-2-1), each way. */
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

type Rgb = [number, number, number];

function hsl([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function fromHsl(h: number, s: number, l: number): Rgb {
  if (!s) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => {
    t = ((t % 1) + 1) % 1;
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

/**
 * A theme color ("RRGGBB") lightened or darkened as Word does it for its own attributes (w:themeFillTint, w:themeFillShade,
 * w:themeTint, w:themeShade: ECMA-376 Part 1, 17.3.4), not as DrawingML's a:tint and a:shade: the luminance of its HSL form is
 * moved toward white or black. `tint` and `shade` are the attribute's value as a fraction of 255, 1 for no change.
 */
export function wordTintShade(hex: string, tint: number, shade: number): string {
  const [h, s, l] = hsl([0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb);
  return hexOf(fromHsl(h, s, clamp((l * clamp(tint) + 1 - clamp(tint)) * clamp(shade))));
}

const hexOf = (c: Rgb): string => c.map((v) => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();

/** A colour given as linear RGB fractions (scrgbClr's r, g and b) as "RRGGBB". */
export function linearHex(r: number, g: number, b: number): string {
  return hexOf([r, g, b].map((v) => toSrgb(clamp(v))) as Rgb);
}

/** An HSL colour (hslClr: hue in 60,000ths of a degree, saturation and luminance as fractions) as "RRGGBB". */
export function hslHex(hue: number, sat: number, lum: number): string {
  return hexOf(fromHsl(clamp(hue / 21600000), clamp(sat), clamp(lum)));
}

/**
 * The color of an a:scrgbClr or a:hslClr as "RRGGBB" (ECMA-376 Part 1, 20.1.2.3.30 and 20.1.2.3.13); null for another element. A part
 * that is no number is taken as the middle (a full saturation, a hue of 0), not as none, which could make a damaged color black.
 */
export function partsColorHex(c: Pick<Element, 'localName' | 'getAttribute'>): string | null {
  const part = (k: string, dflt = 0.5) => dmlFraction(c.getAttribute(k), dflt);
  if (c.localName === 'scrgbClr') return linearHex(part('r'), part('g'), part('b'));
  return c.localName === 'hslClr' ? hslHex(dmlDegrees(c.getAttribute('hue')) * 60000, part('sat', 1), part('lum')) : null;
}

/**
 * A theme color's RRGGBB from its slot's color element (CT_Color, ECMA-376 Part 1, 20.1.6.2 clrScheme): a system color's last color,
 * a color given by its parts or its name as the color it is, else its value; null where it has none.
 */
export function themeSlotHex(c: Element): string | null {
  if (c.localName === 'sysClr') return systemColorHex(c);
  return partsColorHex(c) ?? (c.localName === 'prstClr' ? presetColorHex(c.getAttribute('val') ?? '') : c.getAttribute('val'));
}

/** A colour ("RRGGBB") with the changes in `mods` (the colour element's children) applied, as "#rrggbb". */
export function applyColorMods(hex: string, mods: Iterable<Pick<Element, 'localName' | 'getAttribute'>>): string {
  const n = parseInt(hex.padStart(6, '0').slice(-6), 16);
  let c: Rgb = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  const inHsl = (fn: (h: number, s: number, l: number) => Rgb) => { const [h, s, l] = hsl(c); c = fn(h, s, l); };
  const RGB = ['red', 'green', 'blue'];
  for (const m of mods) {
    const name = m.localName;
    const raw = m.getAttribute('val');
    const f = dmlFraction(raw, 1);
    const k = RGB.findIndex((x) => name.startsWith(x));
    if (k >= 0) {
      // red, green, blue (set), redMod... (scaled), redOff... (moved)
      const op = name.slice(RGB[k].length);
      c[k] = clamp(op === 'Mod' ? c[k] * f : op === 'Off' ? c[k] + dmlFraction(raw) : dmlFraction(raw, c[k]));
      continue;
    }
    switch (name) {
      case 'tint': c = c.map((v) => toSrgb(1 - (1 - toLinear(v)) * clamp(f))) as Rgb; break;
      case 'shade': c = c.map((v) => toSrgb(toLinear(v) * clamp(f))) as Rgb; break;
      case 'lumMod': inHsl((h, s, l) => fromHsl(h, s, clamp(l * f))); break;
      case 'lumOff': inHsl((h, s, l) => fromHsl(h, s, clamp(l + dmlFraction(raw)))); break;
      case 'lum': inHsl((h, s) => fromHsl(h, s, clamp(f))); break;
      case 'satMod': inHsl((h, s, l) => fromHsl(h, clamp(s * f), l)); break;
      case 'satOff': inHsl((h, s, l) => fromHsl(h, clamp(s + dmlFraction(raw)), l)); break;
      case 'sat': inHsl((h, _s, l) => fromHsl(h, clamp(f), l)); break;
      // hue: 60,000ths of a degree; an offset stops at 0 and 360 degrees
      case 'hueMod': inHsl((h, s, l) => fromHsl(clamp(h * f), s, l)); break;
      case 'hueOff': inHsl((h, s, l) => fromHsl(clamp(h + dmlDegrees(raw) / 360), s, l)); break;
      case 'hue': inHsl((h, s, l) => fromHsl(clamp(dmlDegrees(raw, h * 360) / 360), s, l)); break;
      case 'comp': inHsl((h, s, l) => fromHsl(h + 0.5, s, l)); break;
      case 'inv': c = c.map((v) => 1 - v) as Rgb; break;
      // gray: weighted as LibreOffice weighs it for Office's files
      case 'gray': { const y = c[0] * 0.22 + c[1] * 0.72 + c[2] * 0.06; c = [y, y, y]; break; }
      case 'gamma': c = c.map(toSrgb) as Rgb; break;
      case 'invGamma': c = c.map(toLinear) as Rgb; break;
    }
  }
  return '#' + hexOf(c).toLowerCase();
}

/** The theme's own color names (ECMA-376 part 1, 20.1.6.2 clrScheme): the only ones a color map can point at. */
const THEME_COLOR_NAMES = new Set(['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']);

const ownValue = <T>(o: Record<string, T> | null | undefined, k: string): T | undefined => (o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

/**
 * The theme color a scheme color name (tx1, bg1, accent2…) is, through the color maps given (the
 * first that names it wins; a map may be a file's, so only its own entries that name a real theme
 * color count, never "constructor"). A name no map has is itself, when it is a theme color's.
 */
export function themeColorHex(colors: Record<string, string>, name: string, ...maps: (Record<string, string> | null | undefined)[]): string | null {
  let key: string | undefined;
  for (const m of maps) {
    const v = ownValue(m, name);
    if (v !== undefined && THEME_COLOR_NAMES.has(v)) { key = v; break; }
  }
  key ??= name;
  if (!THEME_COLOR_NAMES.has(key)) return null;
  const hex = ownValue(colors, key);
  return typeof hex === 'string' ? hex : null;
}

/**
 * How a line (a:ln) with dashes of its own lengths shows here: dots where none is longer than the line is wide, dashes otherwise
 * (ECMA-376 Part 1, 20.1.8.21 custDash, 20.1.8.22 ds: in thousandths of a percent of the line's width, or percent). Undefined: it has none.
 */
export function customDash(ln: Element | null | undefined): 'dot' | 'dash' | undefined {
  const own = Array.from(ln?.children ?? []).find((k) => k.localName === 'custDash');
  const long = Array.from(own?.children ?? []).filter((k) => k.localName === 'ds').map((d) => dmlFraction(d.getAttribute('d'), 0));
  return long.length ? (long.every((d) => d <= 1) ? 'dot' : 'dash') : undefined;
}

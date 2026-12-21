// File > Print > Color, Grayscale or Pure Black and White, applied to the pages' own markup (SVG
// and HTML), so lines and text stay sharp: a CSS filter would make the browser print the page as a
// picture. Pictures in the pages are made gray separately (print-pictures.ts).
//
// Grayscale: each color its luminance, by the Rec. 709 weights (ITU-R BT.709-6, item 3.2), as gray.
// Pure Black and White, as PowerPoint's: text and lines black; fills black when dark (a wedge bond,
// an arrowhead, a dark shape) and white when light, so what was drawn on a light fill still shows.

import type { ColorMode } from './print-job';

/** Colors CSS names that drawings and pages use; any other name is left as it is (`named` can add one). */
const NAMED: Record<string, [number, number, number]> = {
  black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], green: [0, 128, 0], blue: [0, 0, 255],
  yellow: [255, 255, 0], orange: [255, 165, 0], purple: [128, 0, 128], gray: [128, 128, 128], grey: [128, 128, 128],
  silver: [192, 192, 192], maroon: [128, 0, 0], navy: [0, 0, 128], teal: [0, 128, 128], olive: [128, 128, 0],
  lime: [0, 255, 0], aqua: [0, 255, 255], cyan: [0, 255, 255], fuchsia: [255, 0, 255], magenta: [255, 0, 255],
  brown: [165, 42, 42], pink: [255, 192, 203], darkgray: [169, 169, 169], darkgrey: [169, 169, 169],
  lightgray: [211, 211, 211], lightgrey: [211, 211, 211], darkred: [139, 0, 0], darkblue: [0, 0, 139], darkgreen: [0, 100, 0],
};

type Rgba = { r: number; g: number; b: number; a: number | null };

function parseColor(s: string): Rgba | null {
  const t = s.trim().toLowerCase();
  let m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(t);
  if (m) {
    const h = m[1];
    const full = h.length <= 4 ? [...h].map((c) => c + c).join('') : h;
    const a = full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : null;
    return { r: parseInt(full.slice(0, 2), 16), g: parseInt(full.slice(2, 4), 16), b: parseInt(full.slice(4, 6), 16), a };
  }
  m = /^rgba?\(\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/.exec(t);
  if (m) {
    const ch = (v: string) => Math.max(0, Math.min(255, v.endsWith('%') ? (parseFloat(v) * 255) / 100 : parseFloat(v)));
    const a = m[4] === undefined ? null : Math.max(0, Math.min(1, m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])));
    return { r: ch(m[1]), g: ch(m[2]), b: ch(m[3]), a };
  }
  const n = NAMED[t];
  return n ? { r: n[0], g: n[1], b: n[2], a: null } : null;
}

/** Luminance 0 (black) to 1 (white), from sRGB values (Rec. 709 weights). */
const luma = (c: Rgba) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;

const hex2 = (v: number) => Math.round(v).toString(16).padStart(2, '0');
function writeColor(v: number, a: number | null): string {
  const g = hex2(v);
  if (a === null || a >= 1) return `#${g}${g}${g}`;
  return `rgba(${Math.round(v)},${Math.round(v)},${Math.round(v)},${+a.toFixed(3)})`;
}

/** What a color is painting: text, a line (stroke, border) or a fill (a shape, a background). */
export type Paint = 'text' | 'line' | 'fill';

/** One color as printed in the mode (the same text when it isn't a color this knows). */
export function printColor(value: string, mode: ColorMode, paint: Paint): string {
  if (mode === 'color') return value;
  const c = parseColor(value);
  if (!c) return value;
  const L = luma(c);
  if (mode === 'gray') return writeColor(L * 255, c.a);
  // a see-through color stays see-through, in black or white
  if (paint === 'fill') return writeColor(L < 0.5 ? 0 : 255, c.a);
  // (only white itself, on a dark fill, stays white: yellow text would be lost on white paper)
  return writeColor(L > 0.97 ? 255 : 0, c.a);
}

/** Every color in a value ("1px solid red", "#f00", "rgb(1, 2, 3)"), each changed; url(…) references kept. */
function recolorValue(v: string, mode: ColorMode, paint: Paint): string {
  return v.replace(/url\([^)]*\)|#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\b[a-zA-Z]+\b/g, (tok) => (tok.startsWith('url(') ? tok : printColor(tok, mode, paint)));
}

const CSS_PAINT: Record<string, Paint> = {
  color: 'text', fill: 'fill', stroke: 'line', 'stop-color': 'fill', 'flood-color': 'fill', 'lighting-color': 'fill',
  background: 'fill', 'background-color': 'fill', 'outline-color': 'line', 'text-decoration-color': 'line', 'caret-color': 'line',
  'column-rule-color': 'line',
};
const paintOfCss = (prop: string): Paint | null => CSS_PAINT[prop] ?? (/^border(-[a-z]+)*$/.test(prop) && !/(width|style|radius|collapse|spacing|image)/.test(prop) ? 'line' : null);

/** CSS declarations (a style attribute's or a style sheet's) with their colors changed. */
function recolorCss(css: string, mode: ColorMode, text: boolean): string {
  return css.replace(/(^|[;{\s])([a-z-]+)(\s*:\s*)([^;}]+)/g, (all, pre: string, prop: string, colon: string, value: string) => {
    let p = paintOfCss(prop);
    if (!p) return all;
    if (p === 'fill' && prop === 'fill' && text) p = 'text';
    return `${pre}${prop}${colon}${recolorValue(value, mode, p)}`;
  });
}

const ATTR_PAINT: Record<string, Paint> = { fill: 'fill', stroke: 'line', 'stop-color': 'fill', 'flood-color': 'fill', 'lighting-color': 'fill', color: 'text', bgcolor: 'fill' };
const TEXT_TAGS = new Set(['text', 'tspan', 'textpath']);

/**
 * Pages (SVG or HTML markup) with their colors as printed in Grayscale or Pure Black and White:
 * the color attributes of every tag, its style attribute and style sheets. Text between tags
 * (the words of a page) is never touched.
 */
export function recolorMarkup(html: string, mode: ColorMode): string {
  if (mode === 'color') return html;
  return html.replace(/<style\b[^>]*>[\s\S]*?<\/style>|<([a-zA-Z][\w:-]*)(\s[^>]*)?>/g, (tag: string, name: string | undefined, attrs: string | undefined) => {
    if (!name) {
      const open = tag.indexOf('>') + 1, close = tag.lastIndexOf('<');
      return tag.slice(0, open) + recolorCss(tag.slice(open, close), mode, false) + tag.slice(close);
    }
    if (!attrs) return tag;
    const text = TEXT_TAGS.has(name.toLowerCase());
    const out = attrs.replace(/(\s)([\w:-]+)(\s*=\s*)("([^"]*)"|'([^']*)')/g, (all, sp: string, an: string, eq: string, _q: string, dq: string | undefined, sq: string | undefined) => {
      const a = an.toLowerCase();
      const v = dq ?? sq ?? '';
      const quote = dq !== undefined ? '"' : "'";
      if (a === 'style') return `${sp}${an}${eq}${quote}${recolorCss(v, mode, text)}${quote}`;
      let p = ATTR_PAINT[a];
      if (!p) return all;
      if (p === 'fill' && a === 'fill' && text) p = 'text';
      return `${sp}${an}${eq}${quote}${recolorValue(v, mode, p)}${quote}`;
    });
    return `<${name}${out}>`;
  });
}
